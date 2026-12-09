import { describe, expect, it } from 'vitest';
import { isEssentialSubcategory, matchRecommendationRule, ruleForTargetKey } from './recommendation-rules';

describe('ruleForTargetKey', () => {
  it('acha a regra e o nome pelo target_key', () => {
    expect(ruleForTargetKey('app-transporte:uber')).toMatchObject({ rule: { id: 'app-transporte', action: 'substituir' }, label: 'Uber' });
    expect(ruleForTargetKey('clubes:uber one')?.label).toBe('Uber One');
    expect(ruleForTargetKey('streaming:uber')).toBeNull();
    expect(ruleForTargetKey('app-transporte:Uber')).toBeNull();
  });
});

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
  it('uber one e 99 sozinho', () => {
    expect(matchRecommendationRule('UBER ONE')?.targetKey).toBe('clubes:uber one');
    expect(matchRecommendationRule('99')?.rule.id).toBe('app-transporte');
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
  it('reconhece os nomes reais do modelo', () => {
    for (const n of [
      'Aluguel/Financiamento', 'Condomínio', 'IPVA', 'Parcelas do Carro', 'Seguro Automóvel',
      'Seguro residencial', 'Seguro de Vida', 'Mensalidade Escolar', 'Material Escolar', 'Remédios',
      'Plano de Saúde', 'Impostos', 'Parcelas de Empréstimos', 'Aluguel / Financiamento',
    ]) expect(isEssentialSubcategory(n), n).toBe(true);
  });
  it('não pega o resto', () => {
    expect(isEssentialSubcategory('Restaurantes')).toBe(false);
    expect(isEssentialSubcategory('Aluguel de Carro')).toBe(false);
  });
});
