export const NO_CATEGORY = 'sem-categoria';
export const TRANSFERS = 'transferencias';
const RESERVES = 'aportes';

type GroupableTx = {
  kind: string;
  amount: number;
  category_id: string | null;
  categories: { name: string; color: string } | null;
};

export type TxGroup<T> = { key: string; name: string; color: string | null; kind: string; total: number; count: number; txs: T[] };

// Ordem da tela: "Sem categoria" primeiro, despesas, receitas, aportes e "Transferências" no fim.
const RANK: Record<string, number> = { [NO_CATEGORY]: 0, despesa: 1, receita: 2, reserva: 3, [TRANSFERS]: 4 };

/** Agrupa os lançamentos do mês por categoria; dentro de cada faixa, maior total primeiro. */
export function groupTransactions<T extends GroupableTx>(txs: T[]): TxGroup<T>[] {
  const groups = new Map<string, TxGroup<T> & { cents: number }>();
  for (const tx of txs) {
    const [key, name, kind] =
      tx.kind === 'transferencia' ? [TRANSFERS, 'Transferências', TRANSFERS]
      : tx.category_id && tx.categories ? [tx.category_id, tx.categories.name, tx.kind]
      : tx.kind === 'reserva' ? [RESERVES, 'Aportes', 'reserva']
      : [NO_CATEGORY, 'Sem categoria', NO_CATEGORY];
    let g = groups.get(key);
    if (!g) {
      g = { key, name, color: key === tx.category_id ? tx.categories!.color : null, kind, total: 0, count: 0, txs: [], cents: 0 };
      groups.set(key, g);
    }
    g.txs.push(tx);
    g.count += 1;
    g.cents += Math.round(Number(tx.amount) * 100);
  }
  return [...groups.values()]
    .map(({ cents, ...g }) => ({ ...g, total: cents / 100 }))
    .sort((a, b) => (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9) || b.total - a.total);
}
