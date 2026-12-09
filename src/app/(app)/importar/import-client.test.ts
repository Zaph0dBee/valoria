import { describe, expect, it } from 'vitest';
import type { ParsedRow } from '@/actions/imports';
import { splitDuplicates } from '@/lib/import-dedupe';
import { invertSigns } from '@/lib/import-review';
import {
  PASTE_EXAMPLE,
  attentionRank,
  duplicatesFirst,
  mergeStatements,
  readPasted,
  undoSuggestedTransfer,
} from './import-client';

const row = (occurred_on: string, description: string, amount = 10): ParsedRow => ({
  occurred_on,
  amount,
  kind: 'despesa',
  description,
});

describe('mergeStatements', () => {
  it('tira o que se repete entre extratos que se sobrepõem, sem perder compras iguais do mesmo arquivo', () => {
    const outubro = [row('2026-10-30', 'Padaria'), row('2026-10-30', 'Padaria'), row('2026-11-01', 'Mercado')];
    const novembro = [
      row('2026-10-30', 'Padaria'),
      row('2026-10-30', 'Padaria'),
      row('2026-10-30', 'Padaria'), // 3ª compra igual: só aparece no segundo extrato
      row('2026-11-01', 'MERCADO'),
      row('2026-11-02', 'Farmácia'),
    ];

    const { rows, repeated } = mergeStatements([outubro, novembro]);

    expect(rows.map((r) => `${r.occurred_on} ${r.description}`)).toEqual([
      '2026-10-30 Padaria',
      '2026-10-30 Padaria',
      '2026-11-01 Mercado',
      '2026-10-30 Padaria',
      '2026-11-02 Farmácia',
    ]);
    expect(repeated).toBe(3);
  });

  it('um arquivo só passa inteiro', () => {
    const unico = [row('2026-11-01', 'Uber'), row('2026-11-01', 'Uber')];
    expect(mergeStatements([unico])).toEqual({ rows: unico, repeated: 0 });
  });
});

describe('duplicatesFirst', () => {
  it('com duas linhas iguais e uma já gravada, o servidor descarta a "já existe", não a nova', () => {
    const gravada = row('2026-11-10', 'CONTA DE LUZ');
    // Na tela a nova (ligada à conta) fica em cima e a "já existe" vai para o fim.
    const nova = { ...row('2026-11-10', 'CONTA DE LUZ'), recurring_rule_id: 'luz', recurring_occurrence_date: '2026-11-10' };
    const jaExiste = { ...row('2026-11-10', 'CONTA DE LUZ'), duplicada: true };
    const tela = [nova, jaExiste];

    // O mesmo cálculo que importTransactions faz com as linhas na ordem em que as recebe.
    const { fresh, duplicates } = splitDuplicates(duplicatesFirst(tela), [gravada]);

    expect(fresh).toEqual([nova]);
    expect(duplicates).toEqual([jaExiste]);
    expect(tela).toEqual([nova, jaExiste]); // a ordem na tela não muda
  });
});

describe('attentionRank', () => {
  it('transferência sugerida no topo, depois sem categoria, resolvidas e "já existe" no fim', () => {
    const resolvida = { ...row('2026-11-01', 'Mercado'), category_id: 'c1' };
    const jaExiste = { ...row('2026-11-01', 'Padaria'), duplicada: true };
    const semCategoria = row('2026-11-01', 'Farmácia');
    const sugerida = {
      ...row('2026-11-01', 'PIX EMPRESA'),
      kind: 'transferencia' as const,
      direction: 'in' as const,
      transfer_profile_id: 'pj',
      transfer_reason: 'pro_labore' as const,
      transferenciaSugerida: true,
    };

    const ordem = [jaExiste, resolvida, semCategoria, sugerida].sort((a, b) => attentionRank(a) - attentionRank(b));

    expect(ordem).toEqual([sugerida, semCategoria, resolvida, jaExiste]);
  });
});

describe('undoSuggestedTransfer', () => {
  const sugerida = {
    ...row('2026-11-05', 'PIX EMPRESA'),
    kind: 'transferencia' as const,
    direction: 'in' as const,
    transfer_profile_id: 'pj',
    transfer_reason: 'pro_labore' as const,
    transferenciaSugerida: true,
  };

  it('volta ao sinal do extrato, e "Inverter sinais" inverte a linha junto com as outras', () => {
    expect(undoSuggestedTransfer(sugerida)).toMatchObject({
      kind: 'receita',
      transfer_profile_id: null,
      transfer_reason: null,
      transferenciaSugerida: false,
    });
    // Como handleInvert faz: desfaz antes de inverter.
    expect(invertSigns([undoSuggestedTransfer(sugerida)])[0]).toMatchObject({ kind: 'despesa', direction: 'out' });
  });

  it('transferência escolhida pela pessoa fica como está', () => {
    const manual = { ...sugerida, transferenciaSugerida: false };
    expect(undoSuggestedTransfer(manual)).toBe(manual);
  });
});

describe('readPasted', () => {
  it('lê o exemplo do próprio campo, com as colunas alinhadas por espaços', () => {
    expect(readPasted(PASTE_EXAMPLE)).toMatchObject({
      rows: [
        { occurred_on: '2026-11-05', amount: 1500, kind: 'receita', description: 'PIX RECEBIDO JOÃO' },
        { occurred_on: '2026-11-06', amount: 120.5, kind: 'despesa', description: 'MERCADO CENTRAL' },
      ],
      errors: [],
    });
  });

  it('o erro fala do texto colado, não de arquivo', () => {
    const { rows, errors } = readPasted('bom dia\ntudo certo?');
    expect(rows).toEqual([]);
    expect(errors.join(' ')).toContain('no texto colado');
    expect(errors.join(' ')).not.toContain('arquivo');
  });
});
