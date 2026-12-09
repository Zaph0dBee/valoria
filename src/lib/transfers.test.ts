import { describe, expect, it } from 'vitest';
import {
  TRANSFER_REASON_LABELS,
  matchExistingTransfers,
  resolveTransferRow,
  suggestTransfers,
  transferView,
} from './transfers';

const names = { pf: 'Você (PF)', loja: 'Loja' };
const proLabore = {
  profile_id: 'loja',
  counterpart_profile_id: 'pf',
  transfer_reason: 'pro_labore' as const,
  amount: 3000,
};

describe('transferView', () => {
  it('vista da empresa (origem): saída com destino', () => {
    expect(transferView(proLabore, 'loja', names)).toEqual({ sign: -1, label: 'Pró-labore → Você (PF)' });
  });

  it('vista da PF (destino): entrada com origem', () => {
    expect(transferView(proLabore, 'pf', names)).toEqual({ sign: 1, label: 'Pró-labore · Loja' });
  });

  it('consolidado: neutro, mostra origem e destino', () => {
    expect(transferView(proLabore, null, names)).toEqual({ sign: 0, label: 'Pró-labore: Loja → Você (PF)' });
  });

  it('aporte de capital visto da PF (origem)', () => {
    const aporte = { profile_id: 'pf', counterpart_profile_id: 'loja', transfer_reason: 'aporte_capital' as const, amount: 500 };
    expect(transferView(aporte, 'pf', names)).toEqual({ sign: -1, label: 'Aporte de capital → Loja' });
  });

  it('perfil desconhecido vira "outro perfil"', () => {
    expect(transferView(proLabore, 'pf', {})).toEqual({ sign: 1, label: 'Pró-labore · outro perfil' });
  });
});

describe('TRANSFER_REASON_LABELS', () => {
  it('tem os rótulos do spec', () => {
    expect(TRANSFER_REASON_LABELS).toEqual({
      pro_labore: 'Pró-labore',
      lucros: 'Lucros',
      aporte_capital: 'Aporte de capital',
      outro: 'Transferência',
    });
  });
});

describe('resolveTransferRow', () => {
  it('saída no extrato: origem é o perfil do import', () => {
    expect(resolveTransferRow({ direction: 'out', transfer_profile_id: 'pf' }, 'loja')).toEqual({
      profile_id: 'loja',
      counterpart_profile_id: 'pf',
    });
  });

  it('entrada no extrato: origem é o outro perfil', () => {
    expect(resolveTransferRow({ direction: 'in', transfer_profile_id: 'loja' }, 'pf')).toEqual({
      profile_id: 'loja',
      counterpart_profile_id: 'pf',
    });
  });
});

describe('matchExistingTransfers', () => {
  const t = (occurred_on: string, amount = 3000, profile_id = 'loja', counterpart_profile_id = 'pf') => ({
    occurred_on, amount, profile_id, counterpart_profile_id,
  });

  it('mesma transferência 2 dias depois no outro extrato → já registrada', () => {
    const row = t('2026-01-07');
    expect(matchExistingTransfers([row], [t('2026-01-05')])).toEqual({ fresh: [], already: [row] });
  });

  it('4 dias de diferença → nova', () => {
    const row = t('2026-01-09');
    expect(matchExistingTransfers([row], [t('2026-01-05')]).fresh).toEqual([row]);
  });

  it('valor diferente → nova', () => {
    expect(matchExistingTransfers([t('2026-01-05', 3000.01)], [t('2026-01-05')]).fresh).toHaveLength(1);
  });

  it('par invertido → nova', () => {
    expect(matchExistingTransfers([t('2026-01-05', 3000, 'pf', 'loja')], [t('2026-01-05')]).fresh).toHaveLength(1);
  });

  it('cada existente casa no máximo uma linha', () => {
    const result = matchExistingTransfers([t('2026-01-05'), t('2026-01-06')], [t('2026-01-05')]);
    expect(result.already).toHaveLength(1);
    expect(result.fresh).toHaveLength(1);
  });

  it('transferências iguais a poucos dias: casa todas, qualquer que seja a ordem', () => {
    const rows = [t('2026-01-02'), t('2026-01-05')];
    expect(matchExistingTransfers(rows, [t('2026-01-04'), t('2026-01-01')]).already).toEqual(rows);
  });
});

describe('suggestTransfers', () => {
  const proLaboreGravado = {
    occurred_on: '2026-12-05',
    amount: 5000,
    profile_id: 'loja',
    counterpart_profile_id: 'pf',
    transfer_reason: 'pro_labore' as const,
  };
  const linha = (occurred_on: string, kind: 'receita' | 'despesa' = 'receita', amount = 5000) => ({
    occurred_on,
    amount,
    kind,
  });

  it('PF importa o PIX recebido da empresa: sugere o pró-labore já lançado pela empresa', () => {
    expect(suggestTransfers([linha('2026-12-06')], [proLaboreGravado], 'pf')).toEqual(
      new Map([[0, { profile_id: 'loja', reason: 'pro_labore' }]]),
    );
  });

  it('empresa importa o PIX enviado: sugere a PF como destino', () => {
    expect(suggestTransfers([linha('2026-12-04', 'despesa')], [proLaboreGravado], 'loja').get(0)).toEqual({
      profile_id: 'pf',
      reason: 'pro_labore',
    });
  });

  it('direção, valor ou data fora: sem sugestão', () => {
    expect(suggestTransfers([linha('2026-12-05', 'despesa')], [proLaboreGravado], 'pf').size).toBe(0);
    expect(suggestTransfers([linha('2026-12-05', 'receita', 5000.01)], [proLaboreGravado], 'pf').size).toBe(0);
    expect(suggestTransfers([linha('2026-12-09')], [proLaboreGravado], 'pf').size).toBe(0);
  });

  it('cada transferência gravada vale para uma linha só', () => {
    const out = suggestTransfers([linha('2026-12-05'), linha('2026-12-06')], [proLaboreGravado], 'pf');
    expect([...out.keys()]).toEqual([0]);
  });

  it('linhas de mesmo valor: a transferência fica com a de data mais próxima, não com a mais antiga', () => {
    // Empresa lançou lucros de 5.000 no dia 10; a venda do dia 8 ("PIX RECEBIDO JOSE") não pode virar o lucro.
    const lucros = { ...proLaboreGravado, occurred_on: '2026-12-10', transfer_reason: 'lucros' as const };
    expect(suggestTransfers([linha('2026-12-08'), linha('2026-12-10')], [lucros], 'pf')).toEqual(
      new Map([[1, { profile_id: 'loja', reason: 'lucros' }]]),
    );
  });

  it('cada linha com a transferência mais próxima; empate fica com a primeira linha', () => {
    const lucros = { ...proLaboreGravado, occurred_on: '2026-12-09', transfer_reason: 'lucros' as const };
    const out = suggestTransfers([linha('2026-12-08'), linha('2026-12-05')], [proLaboreGravado, lucros], 'pf');
    expect(out.get(0)?.reason).toBe('lucros');
    expect(out.get(1)?.reason).toBe('pro_labore');
    expect([...suggestTransfers([linha('2026-12-06'), linha('2026-12-04')], [proLaboreGravado], 'pf').keys()]).toEqual([0]);
  });

  it('sugere a até 2 dias; a 3 não (ao salvar, a transferência marcada ainda casa com 3)', () => {
    expect(suggestTransfers([linha('2026-12-08')], [proLaboreGravado], 'pf').size).toBe(0);
    expect(suggestTransfers([linha('2026-12-02')], [proLaboreGravado], 'pf').size).toBe(0);
    // Única candidata a 2 dias ainda é sugerida (ex.: "RESGATE CDB" 3.000 dois dias antes do
    // pró-labore de 3.000): a tela destaca a sugestão para a pessoa conferir.
    const resgate = { occurred_on: '2026-12-03', amount: 3000, kind: 'receita' as const };
    expect(suggestTransfers([resgate], [{ ...proLaboreGravado, amount: 3000 }], 'pf').get(0)).toEqual({
      profile_id: 'loja',
      reason: 'pro_labore',
    });
  });

  it('linha que já é transferência ocupa a gravada (até 3 dias, qualquer direção) e não recebe sugestão', () => {
    const jaTransferencia = (occurred_on: string) => ({ occurred_on, amount: 5000, kind: 'transferencia' as const });
    expect(suggestTransfers([jaTransferencia('2026-12-02'), linha('2026-12-05')], [proLaboreGravado], 'pf').size).toBe(0);
    expect(suggestTransfers([linha('2026-12-05'), jaTransferencia('2026-12-05')], [proLaboreGravado], 'pf').size).toBe(0);
    expect(suggestTransfers([jaTransferencia('2026-12-01'), linha('2026-12-05')], [proLaboreGravado], 'pf').size).toBe(1);
  });
});
