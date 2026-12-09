import { describe, expect, it } from 'vitest';
import { groupTransactions, NO_CATEGORY, TRANSFERS } from './group-transactions';

const tx = (id: string, kind: string, amount: number, cat: string | null = null) => ({
  id,
  kind,
  amount,
  category_id: cat,
  categories: cat ? { name: cat.toUpperCase(), color: '#000' } : null,
});

describe('groupTransactions', () => {
  it('ordem: sem categoria, despesas pelo maior total, receitas, aportes, transferências', () => {
    const groups = groupTransactions([
      tx('1', 'receita', 5000, 'salario'),
      tx('2', 'transferencia', 300),
      tx('3', 'despesa', 100, 'lazer'),
      tx('4', 'despesa', 900, 'casa'),
      tx('5', 'despesa', 50),
      tx('6', 'reserva', 200, 'aporte'),
      tx('7', 'receita', 10),
    ]);
    expect(groups.map((g) => g.key)).toEqual([NO_CATEGORY, 'casa', 'lazer', 'salario', 'aporte', TRANSFERS]);
    expect(groups[0]).toMatchObject({ name: 'Sem categoria', count: 2 });
    expect(groups[1]).toMatchObject({ name: 'CASA', color: '#000', kind: 'despesa' });
    expect(groups.at(-1)).toMatchObject({ name: 'Transferências', count: 1 });
  });

  it('aporte sem categoria fica num grupo próprio, não em "Sem categoria"', () => {
    const groups = groupTransactions([tx('1', 'reserva', 100), tx('2', 'despesa', 10)]);
    expect(groups.map((g) => g.name)).toEqual(['Sem categoria', 'Aportes']);
  });

  it('soma em centavos, sem erro de ponto flutuante', () => {
    const [g] = groupTransactions([tx('1', 'despesa', 0.1, 'x'), tx('2', 'despesa', 0.2, 'x')]);
    expect(g.total).toBe(0.3);
    expect(g.txs.map((t) => t.id)).toEqual(['1', '2']);
  });

  it('lista vazia', () => {
    expect(groupTransactions([])).toEqual([]);
  });
});
