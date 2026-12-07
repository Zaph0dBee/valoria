import type { TransactionKind } from '@/types/database';
import { normalizeText } from './description-key';

export type DedupeRow = {
  occurred_on: string;
  amount: number;
  kind: TransactionKind;
  description: string;
};

function keyOf(row: DedupeRow): string {
  const cents = Math.round(Number(row.amount) * 100);
  return [row.occurred_on, row.kind, cents, normalizeText(row.description)].join('|');
}

/**
 * Separa as linhas de uma importação entre novas e já existentes no banco.
 * Conta repetições: cada lançamento existente "consome" no máximo uma linha
 * igual do arquivo, então duas compras idênticas legítimas no mesmo dia não
 * se perdem se só uma delas já tinha sido importada.
 */
export function splitDuplicates<T extends DedupeRow>(
  rows: T[],
  existing: DedupeRow[],
): { fresh: T[]; duplicates: T[] } {
  const available = new Map<string, number>();
  for (const e of existing) {
    const k = keyOf(e);
    available.set(k, (available.get(k) ?? 0) + 1);
  }

  const fresh: T[] = [];
  const duplicates: T[] = [];
  for (const r of rows) {
    const k = keyOf(r);
    const left = available.get(k) ?? 0;
    if (left > 0) {
      available.set(k, left - 1);
      duplicates.push(r);
    } else {
      fresh.push(r);
    }
  }
  return { fresh, duplicates };
}

/** Índices (na lista original) das linhas que NÃO duplicam lançamento existente. */
export function freshIndexes(rows: DedupeRow[], existing: DedupeRow[]): Set<number> {
  const { fresh } = splitDuplicates(
    rows.map((r, index) => ({ ...r, index })),
    existing,
  );
  return new Set(fresh.map((r) => r.index));
}
