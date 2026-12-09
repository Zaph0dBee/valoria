import type { TransactionKind } from '@/types/database';
import { descriptionKey, isGeneric } from '@/lib/description-key';

export const MATCH_AMOUNT_TOLERANCE = 0.15;
/** Descrição sem a de sempre (ou, sem histórico, sem o nome da conta): o valor precisa ser quase igual. */
export const MATCH_OTHER_DESCRIPTION_TOLERANCE = 0.03;
export const MATCH_DAYS_BEFORE = 5;
export const MATCH_DAYS_AFTER = 10;
export const LINK_MAX_DAYS = 31;

export type BillRule = {
  id: string;
  name: string;
  kind: TransactionKind;
  amount: number;
  day_of_month: number;
  starts_on: string;
  active: boolean;
  category_id: string | null;
  subcategory_id: string | null;
};

export type Occurrence = {
  rule_id: string;
  name: string;
  kind: TransactionKind;
  amount: number;
  date: string;
  category_id: string | null;
  subcategory_id: string | null;
};

export type BillStatus = 'paga' | 'atrasada' | 'a_vencer';

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate}T12:00:00Z`) / DAY_MS);
}

const cents = (n: number) => Math.round(Number(n) * 100);
const pad = (n: number) => String(n).padStart(2, '0');

export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** Último dia do mês de uma data ISO. */
export function monthEnd(isoDate: string): string {
  const last = new Date(Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)), 0)).getUTCDate();
  return `${monthKey(isoDate)}-${pad(last)}`;
}

/** Data da conta no mês (month 1–12), limitada ao último dia; null antes do mês de starts_on. */
export function occurrenceDate(
  rule: Pick<BillRule, 'day_of_month' | 'starts_on'>,
  year: number,
  month: number,
): string | null {
  if (`${year}-${pad(month)}` < monthKey(rule.starts_on)) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(rule.day_of_month, last))}`;
}

/** Ocorrências de regras ativas com data em [from, to]. */
export function occurrencesBetween(rules: BillRule[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    for (const r of rules) {
      if (!r.active) continue;
      const date = occurrenceDate(r, y, m);
      if (date && date >= from && date <= to) {
        out.push({
          rule_id: r.id,
          name: r.name,
          kind: r.kind,
          amount: r.amount,
          date,
          category_id: r.category_id,
          subcategory_id: r.subcategory_id,
        });
      }
    }
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function billStatus(occurrence: string, paid: boolean, today: string): BillStatus {
  if (paid) return 'paga';
  return occurrence < today ? 'atrasada' : 'a_vencer';
}

/** Palavras do nome da conta que a identificam num extrato ("Conta de luz" → luz). */
const nameWords = (name: string) => descriptionKey(name).split(' ').filter((w) => w.length >= 3 && !isGeneric(w));

/**
 * Encontro guloso linha ↔ ocorrência (mesmo tipo, valor ±15%, data −5/+10 dias), preferindo
 * a descrição conhecida, depois o valor e a data mais próximos. Chave do resultado = índice da linha.
 * paidMonths: `${rule_id}|${monthKey}` das ocorrências já pagas.
 * lastKeys: rule_id → descriptionKey do último pagamento IMPORTADO ligado à conta. A linha precisa
 * ter essa chave (sem ela: uma palavra do nome da conta) ou valor a ±3%: compra de R$ 1.900 não vira
 * "Aluguel R$ 2.000", nem "FARMACIA" R$ 95 vira "Conta manual" R$ 88.
 */
export function matchPlanned<
  R extends { occurred_on: string; amount: number; kind: TransactionKind; description: string },
>(
  rows: R[],
  occurrences: Occurrence[],
  paidMonths: Set<string>,
  lastKeys: Map<string, string> = new Map(),
): Map<number, Occurrence> {
  const names = new Map(occurrences.map((o) => [o.rule_id, nameWords(o.name)]));
  const pairs: { i: number; o: Occurrence; diff: number; days: number; other: number }[] = [];
  rows.forEach((row, i) => {
    const rc = cents(row.amount);
    const key = descriptionKey(row.description);
    const words = new Set(key.split(' '));
    for (const o of occurrences) {
      if (o.kind !== row.kind || paidMonths.has(`${o.rule_id}|${monthKey(o.date)}`)) continue;
      const oc = cents(o.amount);
      const diff = Math.abs(rc - oc);
      if (diff * 100 > Math.round(MATCH_AMOUNT_TOLERANCE * 100) * oc) continue;
      const last = lastKeys.get(o.rule_id);
      const known = last ? last === key : names.get(o.rule_id)!.some((w) => words.has(w));
      const other = known ? 0 : 1;
      if (other && diff * 100 > Math.round(MATCH_OTHER_DESCRIPTION_TOLERANCE * 100) * oc) continue;
      const delta = dayNumber(row.occurred_on) - dayNumber(o.date);
      if (delta < -MATCH_DAYS_BEFORE || delta > MATCH_DAYS_AFTER) continue;
      pairs.push({ i, o, diff, days: Math.abs(delta), other });
    }
  });
  pairs.sort((a, b) => a.other - b.other || a.diff - b.diff || a.days - b.days);
  const result = new Map<number, Occurrence>();
  const used = new Set<Occurrence>();
  for (const p of pairs) {
    if (result.has(p.i) || used.has(p.o)) continue;
    result.set(p.i, p.o);
    used.add(p.o);
  }
  return result;
}

/** Candidatos a vínculo manual: até LINK_MAX_DAYS do vencimento, mais próximos em valor e depois em data. */
export function rankLinkCandidates<T extends { id: string; occurred_on: string; amount: number }>(
  txs: T[],
  occurrence: Pick<Occurrence, 'date' | 'amount'>,
): T[] {
  const od = dayNumber(occurrence.date);
  return txs
    .map((t) => ({
      t,
      days: Math.abs(dayNumber(t.occurred_on) - od),
      diff: Math.abs(cents(t.amount) - cents(occurrence.amount)),
    }))
    .filter((x) => x.days <= LINK_MAX_DAYS)
    .sort((a, b) => a.diff - b.diff || a.days - b.days)
    .map((x) => x.t);
}

/** Data de pagamento padrão: hoje se o vencimento está a até LINK_MAX_DAYS, senão o vencimento. */
export function defaultPaidDate(occurrence: string, today: string): string {
  return Math.abs(dayNumber(today) - dayNumber(occurrence)) <= LINK_MAX_DAYS ? today : occurrence;
}

/** YYYY-MM-01 com mês de 01 a 12. */
export function isMonthStart(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])-01$/.test(s);
}
