import { billStatus, occurrenceDate, type BillRule, type BillStatus } from './planned-bills';

export type MonthRule = BillRule;
export type PaidTx = {
  id: string;
  recurring_rule_id: string;
  recurring_occurrence_date: string;
  amount: number;
  occurred_on: string;
};
export type BillRow<R extends MonthRule = MonthRule> = {
  rule: R;
  date: string;
  status: BillStatus;
  paid: PaidTx | null;
};

/** Linhas do mês (regras ativas com ocorrência, por data) e totais. `paidTxs` = lançamentos ligados com ocorrência no mês. */
export function buildBillsMonth<R extends MonthRule>(
  rules: R[],
  paidTxs: PaidTx[],
  year: number,
  month: number,
  today: string,
) {
  const paidByRule = new Map(paidTxs.map((t) => [t.recurring_rule_id, t]));
  const rows: BillRow<R>[] = [];
  for (const rule of rules) {
    if (!rule.active) continue;
    const date = occurrenceDate(rule, year, month);
    if (!date) continue;
    const paid = paidByRule.get(rule.id) ?? null;
    rows.push({ rule, date, paid, status: billStatus(date, Boolean(paid), today) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));

  const totals = { previsto: 0, jaPago: 0, faltaPagar: 0, receitasPrevistas: 0 };
  for (const { rule, paid } of rows) {
    const amount = Number(rule.amount);
    if (rule.kind === 'receita') totals.receitasPrevistas += amount;
    else if (rule.kind === 'despesa') {
      totals.previsto += amount;
      if (paid) totals.jaPago += Number(paid.amount);
      else totals.faltaPagar += amount;
    }
  }
  return { rows, totals };
}
