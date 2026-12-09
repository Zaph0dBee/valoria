import { describe, expect, it } from 'vitest';
import { descriptionKey, isGeneric, normalizeText, ruleHint } from './description-key';

describe('descriptionKey', () => {
  it('tira acento, data e pontuação', () => {
    expect(descriptionKey('PIX ENVIADO 12/03 João')).toBe('pix enviado joao');
    expect(descriptionKey('UBER *TRIP 8812')).toBe('uber trip');
    expect(descriptionKey('PIX 123')).toBe('pix');
    expect(descriptionKey('123 / 456')).toBe('');
  });
  it('prefixo com asterisco vira palavra solta', () => {
    expect(descriptionKey('IFD*RESTAURANTE Y')).toBe('ifd restaurante y');
  });
  it('normalizeText', () => {
    expect(normalizeText('  Açaí   DA Praça ')).toBe('acai da praca');
  });
});

describe('ruleHint', () => {
  it('sugere a palavra principal, pulando termos de banco', () => {
    expect(ruleHint('UBER *TRIP HELP.UBER.COM')).toBe('uber');
    expect(ruleHint('COMPRA CARTAO NETFLIX.COM')).toBe('netflix');
    expect(ruleHint('Pagamento efetuado - Conta de Luz')).toBe('luz');
    expect(ruleHint('COMPRA CARTAO DEB MC PADARIA X')).toBe('padaria'); // "x" é curta demais
    expect(ruleHint('EBN*SPOTIFY')).toBe('spotify');
  });
  it('junta a palavra seguinte quando ela também identifica', () => {
    expect(ruleHint('UBER *EATS')).toBe('uber eats');
    expect(ruleHint('UBER *TRIP')).toBe('uber'); // "trip" é termo de banco
    expect(ruleHint('PIX ENVIADO JOAO SILVA')).toBe('joao silva');
    expect(ruleHint('COMPRA CARTAO DEB MC 12/03 PADARIA PAO DOURADO')).toBe('padaria pao');
    expect(ruleHint('IFD*RESTAURANTE Y')).toBe('ifd restaurante');
  });
  it('nome com "da/de/do" entra inteiro', () => {
    expect(ruleHint('PIX ENVIADO - Maria da Silva')).toBe('maria da silva');
    expect(ruleHint('PADARIA DO ZE')).toBe('padaria');
  });
  it('sem palavra útil, usa a descrição inteira', () => {
    expect(ruleHint('PIX 123')).toBe('pix');
  });
});

describe('isGeneric', () => {
  it('nenhuma palavra diz quem recebeu ou pagou', () => {
    expect(isGeneric('Pix enviado')).toBe(true);
    expect(isGeneric('PAGAMENTO EFETUADO 12/03')).toBe(true);
    expect(isGeneric('COMPRA CARTAO DEB MC VISA')).toBe(true);
    expect(isGeneric('')).toBe(true);
    expect(isGeneric('PIX ENVIADO JOAO')).toBe(false);
    expect(isGeneric('C&A')).toBe(false);
    expect(isGeneric('BK')).toBe(false);
    expect(isGeneric('APLICACAO')).toBe(false); // investimento: sempre a mesma categoria
  });
});
