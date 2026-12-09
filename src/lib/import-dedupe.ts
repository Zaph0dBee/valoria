import type { TransactionKind, TransferReason } from '@/types/database';
import { normalizeText } from './description-key';

export type DedupeRow = {
  occurred_on: string;
  amount: number;
  kind: TransactionKind;
  /** Só conta na transferência: entrada ou saída para o perfil do extrato. */
  direction?: 'in' | 'out' | null;
  description: string;
};

/** Lançamento gravado como as importações o leem (duplicadas e transferências). */
export type SavedTx = DedupeRow & {
  profile_id: string;
  counterpart_profile_id: string | null;
  transfer_reason: TransferReason | null;
};

/**
 * Entrada ou saída de dinheiro para o perfil do extrato: receita entra, despesa e aporte saem,
 * transferência pela direção. Assim a linha que virou aporte ou transferência ainda casa.
 */
function flowOf(row: DedupeRow): 'in' | 'out' {
  if (row.kind === 'transferencia') return row.direction === 'in' ? 'in' : 'out';
  return row.kind === 'receita' ? 'in' : 'out';
}

function keyOf(row: DedupeRow): string {
  const cents = Math.round(Number(row.amount) * 100);
  return [row.occurred_on, flowOf(row), cents, normalizeText(row.description)].join('|');
}

/** Lançamento gravado visto pelo perfil do extrato: transferência enviada sai, recebida entra. */
export function seenBy<T extends DedupeRow & { profile_id: string }>(t: T, profileId: string): T {
  return t.kind === 'transferencia' ? { ...t, direction: t.profile_id === profileId ? 'out' : 'in' } : t;
}

/**
 * Separa as linhas de uma importação entre novas e já existentes no banco.
 * Conta repetições: cada lançamento existente "consome" no máximo uma linha
 * igual do arquivo, então duas compras idênticas legítimas no mesmo dia não
 * se perdem se só uma delas já tinha sido importada. `matched`: os existentes consumidos.
 */
export function splitDuplicates<T extends DedupeRow, E extends DedupeRow>(
  rows: T[],
  existing: E[],
): { fresh: T[]; duplicates: T[]; matched: E[] } {
  const available = new Map<string, E[]>();
  for (const e of existing) {
    const k = keyOf(e);
    const same = available.get(k);
    if (same) same.push(e);
    else available.set(k, [e]);
  }

  const fresh: T[] = [];
  const duplicates: T[] = [];
  const matched: E[] = [];
  for (const r of rows) {
    const e = available.get(keyOf(r))?.pop();
    if (e) {
      duplicates.push(r);
      matched.push(e);
    } else {
      fresh.push(r);
    }
  }
  return { fresh, duplicates, matched };
}
