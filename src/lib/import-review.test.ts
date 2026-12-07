import { describe, expect, it } from 'vitest';
import { applySuggestions, applyToSame, invertSigns, looksLikeCardBill, type ReviewRow } from './import-review';

const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  occurred_on: '2026-12-01',
  amount: 10,
  kind: 'despesa',
  description: 'Mercado 123',
  direction: 'out',
  ...over,
});

describe('invertSigns', () => {
  it('troca receita/despesa e direção, limpa categoria, vínculo e tocados', () => {
    const [a, b, t] = invertSigns([
      row({ category_id: 'c', touched: true, origem: 'regra', recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-01', conta: { rule_id: 'r', name: 'x', occurrence_date: '2026-12-01' } }),
      row({ kind: 'receita', direction: 'in' }),
      row({ kind: 'transferencia', direction: 'in', transfer_reason: 'lucros' }),
    ]);
    expect(a).toMatchObject({ kind: 'receita', direction: 'in', category_id: null, touched: false, origem: null, conta: null, recurring_rule_id: null, recurring_occurrence_date: null });
    expect(b).toMatchObject({ kind: 'despesa', direction: 'out' });
    expect(t).toMatchObject({ kind: 'transferencia', direction: 'in', transfer_reason: 'lucros' });
  });
});

describe('applyToSame', () => {
  it('copia a categoria só para linhas não tocadas com mesmo tipo e chave', () => {
    const rows = [
      row({ description: 'Mercado 1' }),
      row({ description: 'MERCADO 22' }),
      row({ description: 'Mercado 3', touched: true, category_id: 'x' }),
      row({ description: 'Mercado 4', kind: 'receita' }),
      row({ description: 'Padaria' }),
    ];
    const out = applyToSame(rows, 0, 'cat');
    expect(out.map((r) => r.category_id ?? null)).toEqual(['cat', 'cat', 'x', null, null]);
    expect(out[0].touched).toBe(true);
    expect(out[1].touched).toBeFalsy();
  });
});

describe('applySuggestions', () => {
  it('preenche só linhas não tocadas e marca a conta', () => {
    const rows = [row(), row({ touched: true, category_id: 'mine' }), row({ kind: 'transferencia' })];
    const out = applySuggestions(rows, [
      { category_id: 'a', subcategory_id: null, origem: 'regra', conta: null },
      { category_id: 'b', subcategory_id: null, origem: 'historico', conta: { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05', category_id: 'c' } },
      { category_id: null, subcategory_id: null, origem: null, conta: null },
    ]);
    expect(out[0]).toMatchObject({ category_id: 'a', origem: 'regra' });
    expect(out[1]).toMatchObject({ category_id: 'mine', recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-05', conta: { name: 'Luz' } });
    expect(out[2].category_id ?? null).toBeNull();
  });

  it('não re-marca conta que a pessoa desmarcou', () => {
    const conta = { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05' };
    const sug = { category_id: null, subcategory_id: null, origem: null, conta: { ...conta, category_id: 'c' } };
    const [dismissed, keptTouched] = applySuggestions(
      [
        row({ conta, contaDismissed: true, recurring_rule_id: null, recurring_occurrence_date: null }),
        row({ touched: true, conta, recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-05' }),
      ],
      [sug, { ...sug, conta: { ...sug.conta, rule_id: 'outra' } }],
    );
    expect(dismissed.recurring_rule_id ?? null).toBeNull();
    expect(keptTouched.recurring_rule_id).toBe('r');
  });

  it('sem sugestão de categoria usa a da conta', () => {
    const [r] = applySuggestions([row()], [
      { category_id: null, subcategory_id: null, origem: null, conta: { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05', category_id: 'c' } },
    ]);
    expect(r).toMatchObject({ category_id: 'c', origem: null });
  });
});

describe('applySuggestions com resposta atrasada', () => {
  it('ignora linhas cujo tipo mudou desde o envio', () => {
    const sent = [row(), row()];
    const now = [row({ kind: 'receita' }), row()];
    const sug = { category_id: 'a', subcategory_id: null, origem: 'regra' as const, conta: { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05', category_id: 'a' } };
    const out = applySuggestions(now, [sug, sug], sent);
    expect(out[0].category_id ?? null).toBeNull();
    expect(out[0].recurring_rule_id ?? null).toBeNull();
    expect(out[1].category_id).toBe('a');
  });
});

describe('subcategoria', () => {
  it('sugestão traz a subcategoria junto com a categoria', () => {
    const [a] = applySuggestions([row()], [{ category_id: 'cat', subcategory_id: 'sub', origem: 'historico', conta: null }]);
    expect(a).toMatchObject({ category_id: 'cat', subcategory_id: 'sub' });
  });
  it('escolher subcategoria vale para as linhas iguais; trocar a categoria limpa', () => {
    const rows = [row({ description: 'Uber 1' }), row({ description: 'UBER 2' })];
    const withCat = applyToSame(rows, 0, 'transporte');
    const withSub = applyToSame(withCat, 0, 'transporte', 'apps');
    expect(withSub.map((r) => r.subcategory_id)).toEqual(['apps', 'apps']);
    expect(applyToSame(withSub, 0, 'lazer')[0].subcategory_id).toBeNull();
  });
  it('inverter sinais limpa a subcategoria', () => {
    expect(invertSigns([row({ category_id: 'c', subcategory_id: 's' })])[0].subcategory_id).toBeNull();
  });
  it('fatura de cartão: avisa quando quase tudo é receita, e some depois de inverter', () => {
    const fatura = Array.from({ length: 9 }, () => row({ kind: 'receita' })).concat(row({ kind: 'despesa' }));
    expect(looksLikeCardBill(fatura)).toBe(true);
    expect(looksLikeCardBill(invertSigns(fatura))).toBe(false);
    expect(looksLikeCardBill(fatura.slice(0, 4))).toBe(false);
    const extrato = [...Array(5)].map((_, i) => row({ kind: i < 3 ? 'receita' : 'despesa' }));
    expect(looksLikeCardBill(extrato)).toBe(false);
  });
});
