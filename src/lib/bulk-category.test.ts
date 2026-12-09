import { describe, expect, it } from 'vitest';
import { bulkTarget, commonRuleHint } from './bulk-category';
import { ruleHint } from './description-key';

describe('bulkTarget', () => {
  it('linhas do mesmo perfil e tipo', () => {
    expect(
      bulkTarget([
        { profile_id: 'pf', kind: 'despesa' },
        { profile_id: 'pf', kind: 'despesa' },
      ]),
    ).toEqual({ profile_id: 'pf', kind: 'despesa' });
    expect(bulkTarget([{ profile_id: 'pf', kind: 'reserva' }])).toEqual({ profile_id: 'pf', kind: 'reserva' });
  });

  it('recusa tipos ou perfis misturados', () => {
    expect(bulkTarget([{ profile_id: 'pf', kind: 'despesa' }, { profile_id: 'pf', kind: 'receita' }])).toBeNull();
    expect(bulkTarget([{ profile_id: 'pf', kind: 'despesa' }, { profile_id: 'loja', kind: 'despesa' }])).toBeNull();
  });

  it('recusa transferência e seleção vazia', () => {
    expect(bulkTarget([{ profile_id: 'pf', kind: 'transferencia' }])).toBeNull();
    expect(bulkTarget([])).toBeNull();
  });
});

describe('commonRuleHint', () => {
  it('mesmo estabelecimento em datas diferentes', () => {
    expect(commonRuleHint(['NETFLIX.COM 01/11', 'NETFLIX.COM 01/12'])).toBe(ruleHint('NETFLIX.COM'));
  });

  it('estabelecimentos diferentes não viram regra', () => {
    expect(commonRuleHint(['NETFLIX.COM', 'SPOTIFY'])).toBeNull();
    expect(commonRuleHint([])).toBeNull();
  });

  it('descrição só com termos de extrato não vira regra', () => {
    expect(commonRuleHint(['Pix enviado', 'PIX ENVIADO'])).toBeNull();
  });
});
