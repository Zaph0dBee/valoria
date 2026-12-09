import type { CategoryKind, TransactionKind } from '@/types/database';
import { isGeneric, ruleHint } from './description-key';

/**
 * Perfil e tipo de uma seleção que pode receber a mesma categoria: todas as linhas do mesmo perfil e
 * do mesmo tipo. Transferência não tem categoria. null se vazia ou misturada.
 */
export function bulkTarget(
  rows: { profile_id: string; kind: TransactionKind }[],
): { profile_id: string; kind: CategoryKind } | null {
  const [first] = rows;
  if (!first || first.kind === 'transferencia') return null;
  return rows.every((r) => r.profile_id === first.profile_id && r.kind === first.kind)
    ? { profile_id: first.profile_id, kind: first.kind }
    : null;
}

/** Trecho de regra comum a todas as descrições; null se divergem ou se só há termos de extrato ("pix enviado"). */
export function commonRuleHint(descriptions: string[]): string | null {
  const hints = new Set(descriptions.map(ruleHint));
  const [hint] = hints;
  return hints.size === 1 && hint && !isGeneric(hint) ? hint : null;
}
