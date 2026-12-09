import { describe, expect, it } from 'vitest';
import type { RowSuggestion } from '@/actions/suggestions';
import {
  applySuggestions,
  applyToSame,
  invertSigns,
  isCardBillPayment,
  looksLikeCardBill,
  type ReviewRow,
} from './import-review';

const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  occurred_on: '2026-12-01',
  amount: 10,
  kind: 'despesa',
  description: 'Mercado 123',
  direction: 'out',
  ...over,
});

const sug = (over: Partial<RowSuggestion> = {}): RowSuggestion => ({
  category_id: null,
  subcategory_id: null,
  origem: null,
  conta: null,
  duplicada: false,
  transferencia: null,
  ...over,
});
const luz = { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05', category_id: 'c', subcategory_id: null };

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
      sug({ category_id: 'a', origem: 'regra' }),
      sug({ category_id: 'b', origem: 'historico', conta: luz }),
      sug(),
    ]);
    expect(out[0]).toMatchObject({ category_id: 'a', origem: 'regra' });
    expect(out[1]).toMatchObject({ category_id: 'mine', recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-05', conta: { name: 'Luz' } });
    expect(out[2].category_id ?? null).toBeNull();
  });

  it('não re-marca conta que a pessoa desmarcou', () => {
    const conta = { rule_id: 'r', name: 'Luz', occurrence_date: '2026-12-05' };
    const [dismissed, keptTouched] = applySuggestions(
      [
        row({ conta, contaDismissed: true, recurring_rule_id: null, recurring_occurrence_date: null }),
        row({ touched: true, conta, recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-05' }),
      ],
      [sug({ conta: luz }), sug({ conta: { ...luz, rule_id: 'outra' } })],
    );
    expect(dismissed.recurring_rule_id ?? null).toBeNull();
    expect(dismissed.category_id ?? null).toBeNull();
    expect(keptTouched.recurring_rule_id).toBe('r');
  });

  it('sem sugestão de categoria usa a da conta', () => {
    const [r] = applySuggestions([row()], [sug({ conta: luz })]);
    expect(r).toMatchObject({ category_id: 'c', origem: null });
  });

  it('linha ligada a uma conta com categoria: a da conta vence a sugerida', () => {
    const aluguel = { ...luz, name: 'Aluguel', category_id: 'moradia', subcategory_id: 'aluguel' };
    const [r] = applySuggestions([row()], [sug({ category_id: 'mercado', origem: 'historico', conta: aluguel })]);
    expect(r).toMatchObject({ category_id: 'moradia', subcategory_id: 'aluguel', origem: null, recurring_rule_id: 'r' });
  });

  it('copia duplicada', () => {
    const out = applySuggestions([row(), row({ kind: 'transferencia' })], [sug({ duplicada: true }), sug()]);
    expect(out.map((r) => r.duplicada)).toEqual([true, false]);
  });

  it('transferência já lançada pelo outro perfil: linha não mexida vira transferência', () => {
    const transferencia = { profile_id: 'loja', reason: 'pro_labore' as const };
    const [r, mine] = applySuggestions(
      [
        row({ kind: 'receita', direction: 'in', category_id: 'x', origem: 'regra', recurring_rule_id: 'r', recurring_occurrence_date: '2026-12-05', conta: luz }),
        row({ kind: 'receita', touched: true, category_id: 'salario' }),
      ],
      [sug({ category_id: 'x', transferencia }), sug({ transferencia })],
    );
    expect(r).toMatchObject({
      kind: 'transferencia',
      direction: 'in',
      transfer_profile_id: 'loja',
      transfer_reason: 'pro_labore',
      category_id: null,
      subcategory_id: null,
      origem: null,
      recurring_rule_id: null,
      recurring_occurrence_date: null,
      conta: null,
    });
    expect(mine).toMatchObject({ kind: 'receita', category_id: 'salario' });
  });
});

describe('applySuggestions com resposta atrasada', () => {
  it('ignora linhas cujo tipo mudou desde o envio', () => {
    const sent = [row(), row()];
    const now = [row({ kind: 'receita' }), row()];
    const s = sug({ category_id: 'a', origem: 'regra', conta: { ...luz, category_id: 'a' }, transferencia: { profile_id: 'loja', reason: 'outro' } });
    const out = applySuggestions(now, [s, s], sent);
    expect(out[0].category_id ?? null).toBeNull();
    expect(out[0].recurring_rule_id ?? null).toBeNull();
    expect(out[1].kind).toBe('transferencia');
  });
});

describe('subcategoria', () => {
  it('sugestão traz a subcategoria junto com a categoria', () => {
    const [a] = applySuggestions([row()], [sug({ category_id: 'cat', subcategory_id: 'sub', origem: 'historico' })]);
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

describe('isCardBillPayment', () => {
  it('reconhece pagamento de fatura de cartão', () => {
    for (const d of ['PAGTO FATURA', 'Pagamento de fatura', 'PAG. FATURA NUBANK', 'PAGAMENTO DA FATURA', 'Fatura do cartão', 'FATURA CARTAO VISA']) {
      expect(isCardBillPayment(d), d).toBe(true);
    }
    for (const d of ['COMPRA SUPERMERCADO', 'PAGAMENTO BOLETO ESCOLA', 'FATURAMENTO LOJA']) {
      expect(isCardBillPayment(d), d).toBe(false);
    }
  });

  it('conta de consumo paga como "fatura" não é cartão', () => {
    for (const d of ['PAGAMENTO FATURA VIVO', 'PAG FATURA CLARO', 'PAGTO FATURA ENERGIA', 'PAG FATURA 0412 VIVO', 'PAGAMENTO FATURA INTERNET']) {
      expect(isCardBillPayment(d), d).toBe(false);
    }
  });

  it('cartão de crédito, bandeira, emissor ou "fatura" só com número/data', () => {
    for (const d of [
      'PAG CARTAO CREDITO',
      'PAGAMENTO CARTAO DE CREDITO',
      'PGTO CARTÃO CRÉDITO',
      'PAGAMENTO FATURA 12/2026',
      'PAG FATURA - ITAUCARD',
      'PAGTO FATURA C6',
      'PAGTO FATURA 341 ITAU',
      'PAGAMENTO FATURA MERCADO PAGO',
      'FATURA MASTERCARD',
      'DEB AUT FATURA DE CARTAO',
    ]) {
      expect(isCardBillPayment(d), d).toBe(true);
    }
  });
});
