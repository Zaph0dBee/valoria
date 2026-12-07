import { describe, expect, it } from 'vitest';
import { GROUP_REFERENCES, calcSemaphore, referenceMessage } from './valoria-references';

describe('calcSemaphore', () => {
  it('abaixo da faixa de necessidades não é "dentro da faixa"', () => {
    expect(calcSemaphore(33, GROUP_REFERENCES.necessidades)).toBe('baixo');
  });
  it('dentro e acima da faixa continuam como antes', () => {
    expect(calcSemaphore(50, GROUP_REFERENCES.necessidades)).toBe('ok');
    expect(calcSemaphore(60, GROUP_REFERENCES.necessidades)).toBe('atencao');
    expect(calcSemaphore(70, GROUP_REFERENCES.necessidades)).toBe('alto');
  });
  it('construção: pouco é atenção, muito é bom', () => {
    expect(calcSemaphore(10, GROUP_REFERENCES.construcao)).toBe('atencao');
    expect(calcSemaphore(20, GROUP_REFERENCES.construcao)).toBe('ok');
    expect(calcSemaphore(40, GROUP_REFERENCES.construcao)).toBe('ok');
  });
  it('sem gasto continua neutro', () => {
    expect(calcSemaphore(0, GROUP_REFERENCES.estilo)).toBe('neutro');
  });
});

describe('referenceMessage', () => {
  it('explica quando está abaixo da faixa', () => {
    const msg = referenceMessage('Estilo de vida', 1, GROUP_REFERENCES.estilo, 'baixo');
    expect(msg).toContain('abaixo da faixa');
    expect(msg).not.toContain('Sem dados');
  });
});
