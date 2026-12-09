import { describe, expect, it } from 'vitest';
import { groupTransactions, NO_CATEGORY, recommendationsForGroup, TRANSFERS } from './group-transactions';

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
    // Sem categoria mistura despesa 50 e receita 10: o total é o líquido, com sinal.
    expect(groups[0]).toMatchObject({ name: 'Sem categoria', count: 2, total: -40 });
    expect(groups[1]).toMatchObject({ name: 'CASA', color: '#000', kind: 'despesa', total: -900 });
    expect(groups[3]).toMatchObject({ key: 'salario', total: 5000 });
    expect(groups[4]).toMatchObject({ key: 'aporte', total: -200 });
    expect(groups.at(-1)).toMatchObject({ name: 'Transferências', count: 1 });
  });

  it('aporte sem categoria fica num grupo próprio, não em "Sem categoria"', () => {
    const groups = groupTransactions([tx('1', 'reserva', 100), tx('2', 'despesa', 10)]);
    expect(groups.map((g) => g.name)).toEqual(['Sem categoria', 'Aportes']);
  });

  it('Sem categoria com mais receita que despesa fica positivo', () => {
    const [g] = groupTransactions([tx('1', 'despesa', 30), tx('2', 'receita', 100.5)]);
    expect(g).toMatchObject({ key: NO_CATEGORY, total: 70.5 });
  });

  it('soma em centavos, sem erro de ponto flutuante', () => {
    const [g] = groupTransactions([tx('1', 'despesa', 0.1, 'x'), tx('2', 'despesa', 0.2, 'x')]);
    expect(g.total).toBe(-0.3);
    expect(g.txs.map((t) => t.id)).toEqual(['1', '2']);
  });

  it('lista vazia', () => {
    expect(groupTransactions([])).toEqual([]);
  });
});

describe('recommendationsForGroup', () => {
  const rec = (action: string, target_type: string, category_id: string | null, txIds: string[]) => ({
    action, target_type, target_key: action === 'diminuir' ? String(category_id) : 'app-transporte:uber', category_id, txIds,
  });
  const recs = [
    rec('substituir', 'estabelecimento', 'transporte', ['1', '2']),
    rec('substituir', 'estabelecimento', 'lazer', ['3']),
    rec('cortar', 'estabelecimento', null, ['4']),
    rec('diminuir', 'categoria', 'lazer', ['3', '5']),
  ];

  it('mesmo alvo em duas categorias aparece em cada uma, com os seus lançamentos', () => {
    const transporte = recommendationsForGroup(recs, 'transporte');
    expect(transporte.targets).toEqual([recs[0]]);
    expect([...transporte.inTargets]).toEqual(['1', '2']);
    expect(transporte.diminuir).toBeNull();
    const lazer = recommendationsForGroup(recs, 'lazer');
    expect(lazer.targets).toEqual([recs[1]]);
    expect([...lazer.inTargets]).toEqual(['3']);
    expect(lazer.diminuir).toBe(recs[3]);
  });

  it('alvo sem categoria vai para "Sem categoria"', () => {
    expect(recommendationsForGroup(recs, NO_CATEGORY).targets).toEqual([recs[2]]);
    expect(recommendationsForGroup(recs, 'casa')).toEqual({ diminuir: null, targets: [], inTargets: new Set() });
  });
});
