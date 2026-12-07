import { describe, expect, it } from 'vitest';
import { buildBillsMonth, type MonthRule, type PaidTx } from './bills-month';

const rule = (o: Partial<MonthRule>): MonthRule => ({
  id: 'r1', name: 'Aluguel', kind: 'despesa', amount: 1000, day_of_month: 10,
  starts_on: '2026-01-01', active: true, category_id: null, subcategory_id: null, ...o,
});
const paid = (o: Partial<PaidTx>): PaidTx => ({
  id: 't1', recurring_rule_id: 'r1', recurring_occurrence_date: '2026-12-10', amount: 1100, occurred_on: '2026-12-12', ...o,
});

describe('buildBillsMonth', () => {
  it('soma previsto, pago e falta pagar só de despesas; receitas à parte', () => {
    const rules = [
      rule({ id: 'r1', amount: 1000 }),
      rule({ id: 'r2', amount: 500, day_of_month: 20 }),
      rule({ id: 'r3', kind: 'receita', amount: 3000, day_of_month: 5 }),
    ];
    const r = buildBillsMonth(rules, [paid({})], 2026, 12, '2026-12-15');
    expect(r.totals).toEqual({ previsto: 1500, jaPago: 1100, faltaPagar: 500, receitasPrevistas: 3000 });
    expect(r.rows.map((x) => [x.rule.id, x.status])).toEqual([
      ['r3', 'atrasada'],
      ['r1', 'paga'],
      ['r2', 'a_vencer'],
    ]);
  });

  it('ignora pausadas e contas que ainda não começaram', () => {
    const r = buildBillsMonth(
      [rule({ active: false }), rule({ id: 'r2', starts_on: '2027-01-01' })],
      [], 2026, 12, '2026-12-01',
    );
    expect(r.rows).toEqual([]);
    expect(r.totals.previsto).toBe(0);
  });

  it('limita o dia ao fim do mês', () => {
    const r = buildBillsMonth([rule({ day_of_month: 31 })], [], 2026, 2, '2026-02-01');
    expect(r.rows[0].date).toBe('2026-02-28');
  });
});
