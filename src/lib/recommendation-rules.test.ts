import { describe, expect, it } from 'vitest';
import { isEssentialSubcategory, matchRecommendationRule } from './recommendation-rules';

describe('matchRecommendationRule', () => {
  it('uber vira app-transporte/substituir', () => {
    const m = matchRecommendationRule('UBER *TRIP HELP.UBER.COM');
    expect(m?.targetKey).toBe('app-transporte:uber');
    expect(m?.rule.action).toBe('substituir');
    expect(m?.rule.text).toBe('Ônibus, metrô ou caminhada');
    expect(m?.label).toBe('Uber');
  });
  it('99 com dígitos mantidos', () => {
    expect(matchRecommendationRule('99APP *99POP')?.rule.id).toBe('app-transporte');
    expect(matchRecommendationRule('99 TECNOLOGIA')?.rule.id).toBe('app-transporte');
    // falso positivo aceito e documentado: "99" como palavra inteira casa
    expect(matchRecommendationRule('PADARIA 99 GRAUS')?.rule.id).toBe('app-transporte');
  });
  it('padrão com mais palavras vence', () => {
    const m = matchRecommendationRule('IFD*CLUBE IFOOD');
    expect(m?.targetKey).toBe('clubes:clube ifood');
    expect(m?.label).toBe('Clube Ifood');
  });
  it('streaming corta', () => {
    const m = matchRecommendationRule('NETFLIX.COM');
    expect(m?.targetKey).toBe('streaming:netflix');
    expect(m?.rule.action).toBe('cortar');
    expect(matchRecommendationRule('HBO MAX')?.rule.id).toBe('streaming');
  });
  it('não casa por engano', () => {
    expect(matchRecommendationRule('MAX ATACADISTA')).toBeNull();
    expect(matchRecommendationRule('CESTA BASICA MERCADO')).toBeNull();
    expect(matchRecommendationRule('PETROBRAS')).toBeNull();
    expect(matchRecommendationRule('SUPERMERCADO')).toBeNull();
  });
  it('tarifas', () => {
    expect(matchRecommendationRule('TARIFA CESTA SERVICOS')?.rule.id).toBe('tarifas');
  });
});

describe('isEssentialSubcategory', () => {
  it('reconhece essenciais por nome normalizado', () => {
    expect(isEssentialSubcategory('Aluguel / Financiamento')).toBe(true);
    expect(isEssentialSubcategory('Remédios')).toBe(true);
    expect(isEssentialSubcategory('IPVA')).toBe(true);
    expect(isEssentialSubcategory('Restaurantes')).toBe(false);
  });
});
