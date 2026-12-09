import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOFX } from './ofx-parser';

const ofx = (...amounts: string[]) =>
  `<OFX><BANKTRANLIST>${amounts
    .map((a) => `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>20261110<TRNAMT>${a}<MEMO>Linha ${a}</STMTTRN>`)
    .join('\n')}</BANKTRANLIST></OFX>`;

const amounts = (text: string) => parseOFX(text).rows.map((r) => [r.amount, r.kind]);

describe('parseOFX', () => {
  it('lê o extrato real de exemplo', () => {
    const text = readFileSync(new URL('../../e2e/fixtures/extrato.ofx', import.meta.url), 'utf8');
    const { rows, errors } = parseOFX(text);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { occurred_on: '2026-11-12', amount: 89.9, kind: 'despesa', description: 'FARMACIA (teste)' },
      { occurred_on: '2026-11-15', amount: 150, kind: 'receita', description: 'REEMBOLSO (teste)' },
    ]);
  });

  it('valores com ponto, vírgula e separador de milhar', () => {
    expect(amounts(ofx('-1234.56', '-1.234,56', '1,234.56', '-50,00', '100'))).toEqual([
      [1234.56, 'despesa'],
      [1234.56, 'despesa'],
      [1234.56, 'receita'],
      [50, 'despesa'],
      [100, 'receita'],
    ]);
  });

  it('um separador só é o decimal (padrão OFX) e aceita sinal +', () => {
    expect(amounts(ofx('-12.345', '+150.00', '1.234.567'))).toEqual([
      [12.345, 'despesa'],
      [150, 'receita'],
      [1234567, 'receita'],
    ]);
  });

  it('pula valor zero ou ilegível', () => {
    expect(amounts(ofx('0.00', 'abc', '-10.00'))).toEqual([[10, 'despesa']]);
  });
});
