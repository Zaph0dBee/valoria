import { describe, expect, it } from 'vitest';
import { seenBy, splitDuplicates, type DedupeRow } from './import-dedupe';

const row = (over: Partial<DedupeRow> = {}): DedupeRow => ({
  occurred_on: '2026-11-05',
  amount: 345.67,
  kind: 'despesa',
  description: 'SUPERMERCADO EXEMPLO',
  ...over,
});

describe('splitDuplicates', () => {
  it('mantém tudo quando não há lançamentos existentes', () => {
    const rows = [row(), row({ amount: 10 })];
    expect(splitDuplicates(rows, [])).toEqual({ fresh: rows, duplicates: [], matched: [] });
  });

  it('pula linha idêntica a um lançamento existente', () => {
    const r = row();
    const result = splitDuplicates([r, row({ amount: 99 })], [row()]);
    expect(result.duplicates).toEqual([r]);
    expect(result.fresh).toEqual([row({ amount: 99 })]);
  });

  it('ignora maiúsculas, acentos e espaços extras na descrição', () => {
    const result = splitDuplicates(
      [row({ description: '  Supermercado   Exemplo ' })],
      [row({ description: 'SUPERMERCADO EXEMPLO' })],
    );
    expect(result.fresh).toHaveLength(0);
    expect(
      splitDuplicates([row({ description: 'Farmácia' })], [row({ description: 'FARMACIA' })]).fresh,
    ).toHaveLength(0);
  });

  it('compara valores em centavos (sem erro de ponto flutuante)', () => {
    const result = splitDuplicates([row({ amount: 0.1 + 0.2 })], [row({ amount: 0.3 })]);
    expect(result.fresh).toHaveLength(0);
  });

  it('conta repetições: dois iguais no arquivo e um no banco → importa um', () => {
    const result = splitDuplicates([row(), row()], [row()]);
    expect(result.fresh).toHaveLength(1);
    expect(result.duplicates).toHaveLength(1);
  });

  it('dois iguais no mesmo arquivo e nada no banco → importa os dois', () => {
    expect(splitDuplicates([row(), row()], []).fresh).toHaveLength(2);
  });

  it('não confunde data, direção ou valor diferentes', () => {
    const existing = [row()];
    expect(splitDuplicates([row({ occurred_on: '2026-11-06' })], existing).fresh).toHaveLength(1);
    expect(splitDuplicates([row({ kind: 'receita' })], existing).fresh).toHaveLength(1);
    expect(splitDuplicates([row({ amount: 345.68 })], existing).fresh).toHaveLength(1);
  });

  it('aceita amount vindo do banco como string', () => {
    const existing = [{ ...row(), amount: '345.67' as unknown as number }];
    expect(splitDuplicates([row()], existing).fresh).toHaveLength(0);
  });

  it('reimportar depois de mudar o tipo: a despesa casa com o aporte ou a transferência gravados', () => {
    expect(splitDuplicates([row()], [row({ kind: 'reserva' })]).fresh).toHaveLength(0);
    const sent = seenBy({ ...row({ kind: 'transferencia' }), profile_id: 'pf' }, 'pf');
    expect(splitDuplicates([row()], [sent]).fresh).toHaveLength(0);
  });

  it('transferência recebida (gravada no outro perfil) casa com a receita do extrato', () => {
    const received = seenBy({ ...row({ kind: 'transferencia' }), profile_id: 'loja' }, 'pf');
    expect(splitDuplicates([row({ kind: 'receita' })], [received]).fresh).toHaveLength(0);
    expect(splitDuplicates([row()], [received]).fresh).toHaveLength(1);
  });

  it('dois iguais no arquivo e uma transferência recebida → importa um e diz qual gravado foi usado', () => {
    const received = seenBy({ ...row({ kind: 'transferencia' }), profile_id: 'loja' }, 'pf');
    const result = splitDuplicates([row({ kind: 'receita' }), row({ kind: 'receita' })], [received, row()]);
    expect(result.fresh).toHaveLength(1);
    expect(result.matched).toEqual([received]);
  });

  it('transferência da linha usa a direção do extrato', () => {
    const t = row({ kind: 'transferencia', direction: 'in' });
    expect(splitDuplicates([t], [row({ kind: 'receita' })]).fresh).toHaveLength(0);
    expect(splitDuplicates([t], [row()]).fresh).toHaveLength(1);
  });
});
