import { describe, expect, it } from 'vitest';
import { descriptionKey, normalizeText } from './description-key';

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
