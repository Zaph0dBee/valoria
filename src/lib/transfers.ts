import type { TransactionKind, TransferReason } from '@/types/database';

export type { TransferReason };

export const TRANSFER_REASON_LABELS: Record<TransferReason, string> = {
  pro_labore: 'Pró-labore',
  lucros: 'Lucros',
  aporte_capital: 'Aporte de capital',
  outro: 'Transferência',
};

type TransferLike = {
  profile_id: string;
  counterpart_profile_id: string;
  transfer_reason: TransferReason;
  amount: number;
};

/**
 * Como uma transferência aparece numa visão:
 * - na origem: saída (sinal −1), "Pró-labore → Você (PF)";
 * - no destino: entrada (+1), "Pró-labore · Loja";
 * - no consolidado (null): neutra (0), "Pró-labore: Loja → Você (PF)".
 */
export function transferView(
  tx: TransferLike,
  viewProfileId: string | null,
  names: Record<string, string>,
): { sign: 1 | -1 | 0; label: string } {
  const reason = TRANSFER_REASON_LABELS[tx.transfer_reason];
  const from = names[tx.profile_id] ?? 'outro perfil';
  const to = names[tx.counterpart_profile_id] ?? 'outro perfil';

  if (viewProfileId === tx.profile_id) return { sign: -1, label: `${reason} → ${to}` };
  if (viewProfileId === tx.counterpart_profile_id) return { sign: 1, label: `${reason} · ${from}` };
  return { sign: 0, label: `${reason}: ${from} → ${to}` };
}

/**
 * Linha de extrato marcada como transferência → origem e destino.
 * Entrada no extrato ("in"): o dinheiro veio do outro perfil para o do import.
 * Saída ("out"): saiu do perfil do import para o outro.
 */
export function resolveTransferRow(
  row: { direction: 'in' | 'out'; transfer_profile_id: string },
  importProfileId: string,
): { profile_id: string; counterpart_profile_id: string } {
  return row.direction === 'in'
    ? { profile_id: row.transfer_profile_id, counterpart_profile_id: importProfileId }
    : { profile_id: importProfileId, counterpart_profile_id: row.transfer_profile_id };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate}T12:00:00Z`) / DAY_MS);
}

const cents = (n: number) => Math.round(Number(n) * 100);

/** Débito numa ponta e crédito na outra costumam cair em dias diferentes. */
export const TRANSFER_MATCH_DAYS = 3;
/**
 * A sugestão é mais estreita: PIX cai no mesmo dia e TED no dia útil seguinte; o 3º dia só aumenta a
 * chance de pegar outra entrada de mesmo valor, que viraria transferência e seria descartada ao salvar.
 */
const TRANSFER_SUGGEST_DAYS = 2;

/**
 * Casa linha ↔ existente de mesma chave com datas a até `toleranceDays`; cada existente
 * casa no máximo uma linha. Linhas em ordem de data pegam a existente livre mais antiga:
 * assim nenhuma fica sem par quando dá para casar todas. Chave do resultado = índice da linha.
 */
function matchByKey<R extends { occurred_on: string }, E extends { occurred_on: string }>(
  rows: R[],
  rowKey: (r: R) => string,
  existing: E[],
  existingKey: (e: E) => string,
  toleranceDays: number,
): Map<number, E> {
  const pool = existing
    .map((e) => ({ e, key: existingKey(e), day: dayNumber(e.occurred_on), used: false }))
    .sort((a, b) => a.day - b.day);
  const hits = new Map<number, E>();
  rows
    .map((r, i) => ({ i, key: rowKey(r), day: dayNumber(r.occurred_on) }))
    .sort((a, b) => a.day - b.day)
    .forEach(({ i, key, day }) => {
      const hit = pool.find((p) => !p.used && p.key === key && Math.abs(p.day - day) <= toleranceDays);
      if (hit) {
        hit.used = true;
        hits.set(i, hit.e);
      }
    });
  return hits;
}

type TransferEnds = { occurred_on: string; amount: number; profile_id: string; counterpart_profile_id: string | null };

/**
 * Separa transferências do import que já existem: mesmo par (origem, destino),
 * mesmo valor em centavos e data com até `toleranceDays` de diferença (o
 * débito na empresa e o crédito na PF costumam cair em dias diferentes).
 * Cada transferência existente casa com no máximo uma linha.
 */
export function matchExistingTransfers<T extends TransferEnds>(
  rows: T[],
  existing: TransferEnds[],
  toleranceDays = TRANSFER_MATCH_DAYS,
): { fresh: T[]; already: T[] } {
  const key = (t: TransferEnds) => `${t.profile_id}|${t.counterpart_profile_id}|${cents(t.amount)}`;
  const hits = matchByKey(rows, key, existing, key, toleranceDays);
  return { fresh: rows.filter((_, i) => !hits.has(i)), already: rows.filter((_, i) => hits.has(i)) };
}

export type TransferSuggestion = { profile_id: string; reason: TransferReason };

/**
 * Linhas de receita/despesa que repetem uma transferência já gravada (em geral lançada pelo
 * outro perfil): mesmo valor, mesma direção para o perfil do extrato e data a até
 * `toleranceDays`. Cada transferência vale para uma linha: a de data mais próxima (empate: a que
 * vem antes no arquivo), para a venda do dia 8 não tomar o lugar do lucro do dia 10.
 * Linha que já é transferência não recebe sugestão, mas ocupa antes a gravada com que vai casar
 * ao salvar (até TRANSFER_MATCH_DAYS). Chave do resultado = índice da linha.
 */
export function suggestTransfers(
  rows: { occurred_on: string; amount: number; kind: TransactionKind }[],
  transfers: (TransferEnds & { counterpart_profile_id: string; transfer_reason: TransferReason })[],
  importProfileId: string,
  toleranceDays = TRANSFER_SUGGEST_DAYS,
): Map<number, TransferSuggestion> {
  const pairs: { i: number; t: (typeof transfers)[number]; suggest: boolean; days: number }[] = [];
  rows.forEach((r, i) => {
    const suggest = r.kind === 'receita' || r.kind === 'despesa';
    if (!suggest && r.kind !== 'transferencia') return;
    for (const t of transfers) {
      const days = Math.abs(dayNumber(r.occurred_on) - dayNumber(t.occurred_on));
      if (cents(r.amount) !== cents(t.amount) || days > (suggest ? toleranceDays : TRANSFER_MATCH_DAYS)) continue;
      // shortcut: a tela não manda a direção da linha que já é transferência, então ela ocupa a gravada de
      // mesmo valor em qualquer direção; mandar `direction` no suggestImport se isso esconder sugestões certas.
      if (suggest && (r.kind === 'receita') !== (t.profile_id !== importProfileId)) continue;
      pairs.push({ i, t, suggest, days });
    }
  });
  // Transferências do arquivo primeiro, depois a menor distância; o sort é estável (empate na ordem das linhas).
  pairs.sort((a, b) => Number(a.suggest) - Number(b.suggest) || a.days - b.days);
  const hits = new Map<number, TransferSuggestion>();
  const taken = new Set<number>();
  const used = new Set<(typeof transfers)[number]>();
  for (const { i, t, suggest } of pairs) {
    if (taken.has(i) || used.has(t)) continue;
    taken.add(i);
    used.add(t);
    if (suggest) {
      hits.set(i, {
        profile_id: t.profile_id === importProfileId ? t.counterpart_profile_id : t.profile_id,
        reason: t.transfer_reason,
      });
    }
  }
  return hits;
}
