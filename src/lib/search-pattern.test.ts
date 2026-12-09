import { describe, expect, it } from 'vitest';
import { accentInsensitivePattern } from './search-pattern';

// Classes [...] e escapes \x de pontuação valem igual no ~* do Postgres e no RegExp com 'i'.
const finds = (term: string, text: string) => new RegExp(accentInsensitivePattern(term), 'i').test(text);

describe('accentInsensitivePattern', () => {
  it('ignora acento e caixa nos dois sentidos', () => {
    expect(finds('farmacia', 'Farmácia São João')).toBe(true);
    expect(finds('farmácia', 'COMPRA FARMACIA SAO JOAO')).toBe(true);
    expect(finds('acai', 'AÇAÍ DA PRAIA')).toBe(true);
    expect(finds('farmacia', 'Mercado')).toBe(false);
  });

  it('trata símbolos da busca como texto', () => {
    expect(finds('(teste)', 'CONTA DE LUZ (teste)')).toBe(true);
    expect(finds('1.5', '125')).toBe(false);
    expect(finds('a+b', 'a+b')).toBe(true);
    expect(finds('e2e-', 'Despesa e2e-abc')).toBe(true);
  });
});
