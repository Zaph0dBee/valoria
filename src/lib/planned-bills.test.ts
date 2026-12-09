import { describe, expect, it } from 'vitest';
import {
  billStatus,
  isMonthStart,
  defaultPaidDate,
  matchPlanned,
  monthKey,
  occurrenceDate,
  occurrencesBetween,
  rankLinkCandidates,
  type BillRule,
  type Occurrence,
} from './planned-bills';
import { descriptionKey } from './description-key';

const rule = (o: Partial<BillRule> = {}): BillRule => ({
  id: 'r1',
  name: 'Aluguel',
  kind: 'despesa',
  amount: 1500,
  day_of_month: 5,
  starts_on: '2026-01-01',
  active: true,
  category_id: null,
  subcategory_id: null,
  ...o,
});

const occ = (o: Partial<Occurrence> = {}): Occurrence => ({
  rule_id: 'r1',
  name: 'Aluguel',
  kind: 'despesa',
  amount: 1500,
  date: '2026-12-05',
  category_id: null,
  subcategory_id: null,
  ...o,
});

const row = (
  occurred_on: string,
  amount: number,
  kind: 'receita' | 'despesa' = 'despesa',
  description = 'PIX ENVIADO JOAO SILVA',
) => ({
  occurred_on,
  amount,
  kind,
  description,
});

describe('occurrenceDate', () => {
  it('limita ao último dia do mês', () => {
    expect(occurrenceDate({ day_of_month: 31, starts_on: '2026-01-01' }, 2026, 2)).toBe('2026-02-28');
    expect(occurrenceDate({ day_of_month: 31, starts_on: '2026-01-01' }, 2028, 2)).toBe('2028-02-29');
  });
  it('só a partir do mês de starts_on', () => {
    const r = { day_of_month: 5, starts_on: '2026-12-01' };
    expect(occurrenceDate(r, 2026, 11)).toBeNull();
    expect(occurrenceDate(r, 2026, 12)).toBe('2026-12-05');
  });
});

describe('occurrencesBetween', () => {
  it('ignora inativas', () => {
    expect(occurrencesBetween([rule({ active: false })], '2026-12-01', '2026-12-31')).toEqual([]);
  });
  it('cobre dois meses', () => {
    const out = occurrencesBetween(
      [rule({ id: 'a', day_of_month: 1 }), rule({ id: 'b', day_of_month: 28 })],
      '2026-11-25',
      '2026-12-10',
    );
    expect(out.map((o) => `${o.rule_id}@${o.date}`).sort()).toEqual(['a@2026-12-01', 'b@2026-11-28']);
  });
});

describe('monthKey / billStatus', () => {
  it('monthKey', () => expect(monthKey('2026-12-05')).toBe('2026-12'));
  it('status', () => {
    expect(billStatus('2026-12-05', false, '2026-12-06')).toBe('atrasada');
    expect(billStatus('2026-12-06', false, '2026-12-06')).toBe('a_vencer');
    expect(billStatus('2026-12-05', true, '2026-12-06')).toBe('paga');
  });
});

describe('matchPlanned', () => {
  // Contas já pagas antes (importado) com a descrição padrão das linhas.
  const m = (rows: ReturnType<typeof row>[], occs = [occ()], paid = new Set<string>()) =>
    matchPlanned(rows, occs, paid, new Map(occs.map((o) => [o.rule_id, descriptionKey('PIX ENVIADO JOAO SILVA')])));

  it('valor dentro de 15%', () => {
    expect(m([row('2026-12-07', 1500)]).size).toBe(1);
    expect(m([row('2026-12-07', 1725)]).size).toBe(1);
    expect(m([row('2026-12-07', 1726)]).size).toBe(0);
  });
  it('janela de datas', () => {
    expect(m([row('2026-11-30', 1500)]).size).toBe(1);
    expect(m([row('2026-11-29', 1500)]).size).toBe(0);
    expect(m([row('2026-12-15', 1500)]).size).toBe(1);
    expect(m([row('2026-12-16', 1500)]).size).toBe(0);
  });
  it('tipo diferente não casa', () => {
    expect(m([row('2026-12-07', 1500, 'receita')]).size).toBe(0);
  });
  it('uma ocorrência por linha', () => {
    const res = m([row('2026-12-06', 1500), row('2026-12-05', 1490)]);
    expect([...res.keys()]).toEqual([0]);
  });
  it('duas contas e uma linha: valor mais próximo', () => {
    const a = occ({ rule_id: 'a', amount: 1500 });
    const b = occ({ rule_id: 'b', amount: 1400 });
    const res = m([row('2026-12-05', 1410)], [a, b]);
    expect(res.get(0)?.rule_id).toBe('b');
  });
  it('mês já pago não casa', () => {
    expect(m([row('2026-12-07', 1500)], [occ()], new Set(['r1|2026-12'])).size).toBe(0);
  });
  it('com pagamento anterior: descrição diferente só casa com valor quase igual (3%)', () => {
    const last = new Map([['r1', descriptionKey('PIX ENVIADO JOAO SILVA')]]);
    const mercado = (amount: number) => row('2026-12-07', amount, 'despesa', 'COMPRA SUPERMERCADO');
    expect(matchPlanned([mercado(1400)], [occ()], new Set(), last).size).toBe(0);
    expect(matchPlanned([mercado(1455)], [occ()], new Set(), last).size).toBe(1);
    expect(matchPlanned([row('2026-12-07', 1400, 'despesa', 'Pix enviado: João Silva 0412')], [occ()], new Set(), last).size).toBe(1);
  });
  it('com pagamento anterior: a linha com a descrição de sempre vence a de valor mais próximo', () => {
    const last = new Map([['r1', descriptionKey('PIX ENVIADO JOAO SILVA')]]);
    const rows = [row('2026-12-05', 1500, 'despesa', 'COMPRA LOJA'), row('2026-12-06', 1600)];
    expect([...matchPlanned(rows, [occ()], new Set(), last).keys()]).toEqual([1]);
  });
  it('sem pagamento importado: sem palavra do nome da conta na descrição, só valor a ±3%', () => {
    const manual = occ({ name: 'Conta manual', amount: 87.65 });
    const farmacia = (amount: number) => row('2026-12-07', amount, 'despesa', 'COMPRA FARMACIA DROGA RAIA');
    expect(matchPlanned([farmacia(95.1)], [manual], new Set()).size).toBe(0);
    expect(matchPlanned([farmacia(90)], [manual], new Set()).size).toBe(1);
  });
  it('sem pagamento importado: palavra útil do nome da conta libera os ±15%', () => {
    const luz = occ({ name: 'Conta de luz', amount: 200 });
    expect(matchPlanned([row('2026-12-07', 225, 'despesa', 'DEB AUT LUZ CEMIG')], [luz], new Set()).size).toBe(1);
    expect(matchPlanned([row('2026-12-07', 225, 'despesa', 'DEB AUT CEMIG')], [luz], new Set()).size).toBe(0);
    // "conta" é palavra de extrato, não identifica a conta.
    expect(matchPlanned([row('2026-12-07', 225, 'despesa', 'PAGAMENTO CONTA 0412')], [luz], new Set()).size).toBe(0);
  });
  it('a linha com o nome da conta vence a de valor mais próximo sem ele', () => {
    const rows = [row('2026-12-05', 1500, 'despesa', 'PIX ENVIADO IMOBILIARIA'), row('2026-12-06', 1600, 'despesa', 'BOLETO ALUGUEL APTO')];
    expect([...matchPlanned(rows, [occ()], new Set()).keys()]).toEqual([1]);
  });
});

describe('rankLinkCandidates', () => {
  it('exclui >31 dias e ordena por valor', () => {
    const txs = [
      { id: 'far', occurred_on: '2027-01-06', amount: 1500 },
      { id: 'b', occurred_on: '2026-12-05', amount: 1300 },
      { id: 'a', occurred_on: '2026-12-05', amount: 1490 },
    ];
    expect(rankLinkCandidates(txs, { date: '2026-12-05', amount: 1500 }).map((t) => t.id)).toEqual(['a', 'b']);
  });
});

describe('defaultPaidDate', () => {
  it('hoje se perto, senão o vencimento', () => {
    expect(defaultPaidDate('2026-10-05', '2026-12-06')).toBe('2026-10-05');
    expect(defaultPaidDate('2026-11-20', '2026-12-06')).toBe('2026-12-06');
  });
});

describe('isMonthStart', () => {
  it('aceita só o dia 1 de um mês real', () => {
    expect(isMonthStart('2026-12-01')).toBe(true);
    expect(isMonthStart('2026-13-01')).toBe(false);
    expect(isMonthStart('2026-00-01')).toBe(false);
    expect(isMonthStart('2026-12-15')).toBe(false);
    expect(isMonthStart('2026-12')).toBe(false);
  });
});
