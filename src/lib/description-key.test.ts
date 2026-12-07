import { describe, expect, it } from 'vitest';
import { descriptionKey, normalizeText, ruleHint } from './description-key';

describe('descriptionKey', () => {
  it('tira acento, data e pontuação', () => {
    expect(descriptionKey('PIX ENVIADO 12/03 João')).toBe('pix enviado joao');
    expect(descriptionKey('UBER *TRIP 8812')).toBe('uber trip');
    expect(descriptionKey('PIX 123')).toBe('pix');
    expect(descriptionKey('123 / 456')).toBe('');
  });
  it('normalizeText', () => {
    expect(normalizeText('  Açaí   DA Praça ')).toBe('acai da praca');
  });
});

describe('ruleHint', () => {
  it('sugere a palavra principal, pulando termos de banco', () => {
    expect(ruleHint('UBER *TRIP HELP.UBER.COM')).toBe('uber');
    expect(ruleHint('COMPRA CARTAO NETFLIX.COM')).toBe('netflix');
    expect(ruleHint('PIX ENVIADO - Maria da Silva')).toBe('maria');
    expect(ruleHint('Pagamento efetuado - Conta de Luz')).toBe('luz');
  });
  it('sem palavra útil, usa a descrição inteira', () => {
    expect(ruleHint('PIX 123')).toBe('pix');
  });
});
