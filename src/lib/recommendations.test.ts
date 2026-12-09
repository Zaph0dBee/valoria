import { describe, expect, it } from 'vitest';
import {
  analyzeSpending,
  baselineFor,
  type RecCategory,
  type RecDecision,
  type RecTx,
} from './recommendations';

let seq = 0;
const tx = (occurred_on: string, amount: number, description: string, category_id: string | null, extra: Partial<RecTx> = {}): RecTx => ({
  id: `t${++seq}`, occurred_on, amount, kind: 'despesa', description, category_id,
  subcategory_id: null, recurring_rule_id: null, ...extra,
});
const cat = (id: string, name: string, extra: Partial<RecCategory> = {}): RecCategory => ({
  id, name, is_tax: false, exclude_from_result: false, planned: 0, ...extra,
});
const CATS = [cat('transp', 'Transporte'), cat('lazer', 'Lazer'), cat('alim', 'Alimentação'), cat('casa', 'Casa')];
const decision = (extra: Partial<RecDecision>): RecDecision => ({
  action: 'cortar', target_type: 'estabelecimento', target_key: 'streaming:netflix', rule_id: 'streaming',
  category_id: 'lazer', label: 'Netflix', status: 'feito', baseline_monthly: 55.9,
  decided_at: '2026-11-10T12:00:00Z', ...extra,
});
const run = (txs: RecTx[], opts: Partial<Parameters<typeof analyzeSpending>[0]> = {}) =>
  analyzeSpending({ txs, categories: CATS, subcategoryNames: {}, decisions: [], month: '2026-12', today: '2027-01-10', ...opts });
// formatMoney usa espaço não separável
const plain = (s: string) => s.replace(/\s/g, ' ');
const history = (amount: number, description: string, category: string) =>
  ['2026-09-10', '2026-10-10', '2026-11-10'].map((d) => tx(d, amount, description, category));

describe('estabelecimentos (substituir/cortar)', () => {
  it('Uber 4x no mês vira uma recomendação substituir', () => {
    const ubers = [10, 20.1, 30.2, 15].map((v, i) => tx(`2026-12-0${i + 1}`, v, 'UBER *TRIP', 'transp'));
    const { recommendations } = run(ubers);
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatchObject({
      action: 'substituir', target_type: 'estabelecimento', target_key: 'app-transporte:uber',
      rule_id: 'app-transporte', category_id: 'transp', label: 'Uber', count: 4, total: 75.3, returned: false,
    });
    expect(recommendations[0].txIds).toEqual(ubers.map((t) => t.id));
  });

  it('mesmo alvo em duas categorias gera uma recomendação em cada', () => {
    const { recommendations } = run([tx('2026-12-01', 10, 'UBER', 'transp'), tx('2026-12-02', 12, 'UBER', null)]);
    expect(recommendations).toHaveLength(2);
    expect(recommendations.map((r) => [r.target_key, r.category_id])).toEqual(expect.arrayContaining([
      ['app-transporte:uber', 'transp'],
      ['app-transporte:uber', null],
    ]));
  });

  it('receita não gera recomendação', () => {
    expect(run([tx('2026-12-01', 10, 'UBER ESTORNO', 'transp', { kind: 'receita' })]).recommendations).toEqual([]);
  });

  it('mantenho esconde para sempre', () => {
    const { recommendations } = run([tx('2026-12-05', 55.9, 'NETFLIX.COM', 'lazer')], {
      decisions: [decision({ status: 'mantenho', baseline_monthly: null })],
    });
    expect(recommendations).toEqual([]);
  });
});

describe('diminuir', () => {
  it('Lazer 200 contra média 100 recomenda; 120 não', () => {
    const recs = run([...history(100, 'CINEMA', 'lazer'), tx('2026-12-10', 200, 'CINEMA', 'lazer')]).recommendations;
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ action: 'diminuir', target_type: 'categoria', target_key: 'lazer', label: 'Lazer', total: 200, count: 1 });
    expect(plain(recs[0].text)).toContain('R$ 100,00 a mais');

    expect(run([...history(100, 'CINEMA', 'lazer'), tx('2026-12-10', 120, 'CINEMA', 'lazer')]).recommendations).toEqual([]);
  });

  it('com só 1 mês de dados antes não há base', () => {
    expect(run([tx('2026-11-10', 100, 'CINEMA', 'lazer'), tx('2026-12-10', 300, 'CINEMA', 'lazer')]).recommendations).toEqual([]);
  });

  it('ignora subcategoria essencial e conta prevista', () => {
    const txs = [
      ...history(100, 'MERCADO', 'casa'),
      tx('2026-12-01', 100, 'MERCADO', 'casa'),
      tx('2026-12-02', 1000, 'IMOBILIARIA', 'casa', { subcategory_id: 'alug' }),
      tx('2026-12-03', 500, 'CONDOMINIO', 'casa', { recurring_rule_id: 'r1' }),
    ];
    expect(run(txs, { subcategoryNames: { alug: 'Aluguel / Financiamento' } }).recommendations).toEqual([]);
  });

  it('acima do planejado', () => {
    const recs = run([tx('2026-12-10', 350, 'CINEMA', 'lazer')], { categories: [cat('lazer', 'Lazer', { planned: 300 })] }).recommendations;
    expect(recs).toHaveLength(1);
    expect(recs[0].action).toBe('diminuir');
    expect(plain(recs[0].text)).toContain('acima do planejado');
  });

  it('mês em andamento só recomenda se já passou do limite', () => {
    const opts = { today: '2026-12-05' };
    expect(run([...history(100, 'CINEMA', 'lazer'), tx('2026-12-02', 90, 'CINEMA', 'lazer')], opts).recommendations).toEqual([]);
    expect(run([...history(100, 'CINEMA', 'lazer'), tx('2026-12-02', 200, 'CINEMA', 'lazer')], opts).recommendations[0].action).toBe('diminuir');
  });

  it('não oferece diminuir quando o excesso vem só de alvo com recomendação própria', () => {
    const recs = run([...history(500, 'MERCADO', 'alim'), tx('2026-12-01', 500, 'MERCADO', 'alim'), tx('2026-12-02', 400, 'IFOOD *REST', 'alim')]).recommendations;
    expect(recs.map((r) => r.action)).toEqual(['substituir']);
  });

  it('compara na mesma base: mercado sobe com iFood estável → diminuir e substituir', () => {
    const txs = [
      ...history(300, 'MERCADO', 'alim'), ...history(400, 'IFOOD *REST', 'alim'),
      tx('2026-12-01', 700, 'MERCADO', 'alim'), tx('2026-12-02', 400, 'IFOOD *REST', 'alim'),
    ];
    const recs = run(txs).recommendations;
    expect(recs.map((r) => [r.action, r.target_key]).sort()).toEqual([['diminuir', 'alim'], ['substituir', 'delivery:ifood']]);
    expect(plain(recs.find((r) => r.action === 'diminuir')!.text)).toContain('R$ 400,00 a mais');
  });

  it('sem gasto antes na categoria (média 0) não recomenda', () => {
    const txs = [...history(100, 'CINEMA', 'lazer').slice(1), tx('2026-12-10', 80, 'MERCADO', 'alim')];
    expect(run(txs).recommendations).toEqual([]);
  });
});

describe('feito e economia', () => {
  const others = [tx('2026-12-03', 80, 'MERCADO', 'alim')];

  it('Netflix feito, dezembro fechado sem Netflix: economizando', () => {
    const a = run(others, { decisions: [decision({})] });
    expect(a.done).toHaveLength(1);
    expect(a.done[0]).toMatchObject({ savings: 55.9, state: 'economizando', refMonth: '2026-12' });
    expect(a.totalSavings).toBe(55.9);
    expect(a.recommendations).toEqual([]);
  });

  it('Netflix voltou a cobrar: recomendação returned e estado voltou', () => {
    const a = run([...others, tx('2026-12-05', 55.9, 'NETFLIX.COM', 'lazer')], { decisions: [decision({})] });
    expect(a.done[0]).toMatchObject({ state: 'voltou', savings: 0 });
    expect(a.recommendations).toHaveLength(1);
    expect(a.recommendations[0]).toMatchObject({ target_key: 'streaming:netflix', returned: true });
  });

  it('feito sem voltar continua oculto', () => {
    const a = run([...others, tx('2026-12-05', 30, 'UBER', 'transp')], {
      decisions: [decision({ action: 'substituir', target_key: 'app-transporte:uber', rule_id: 'app-transporte', baseline_monthly: 100 })],
    });
    expect(a.recommendations).toEqual([]);
    expect(a.done[0]).toMatchObject({ state: 'economizando', savings: 70 });
  });

  it('perfil novo: sem histórico, decisão hoje → previsto sem número', () => {
    const txs = [tx('2026-12-05', 55.9, 'NETFLIX.COM', 'lazer')];
    const today = '2026-12-09';
    const baseline = baselineFor({
      txs, target_type: 'estabelecimento', target_key: 'streaming:netflix', category_id: 'lazer',
      excludeTargetKeys: [], subcategoryNames: {}, before: today,
    });
    expect(baseline).toBeNull();
    const a = run(txs, { today, decisions: [decision({ baseline_monthly: baseline, decided_at: '2026-12-09T15:00:00Z' })] });
    expect(a.done[0]).toMatchObject({ savings: null, state: 'previsto', refMonth: null });
    expect(a.totalSavings).toBe(0);
  });

  it('nenhum mês fechado com dados depois da decisão → previsto', () => {
    const a = run([tx('2026-11-03', 80, 'MERCADO', 'alim')], { decisions: [decision({})] });
    expect(a.done[0]).toMatchObject({ savings: null, state: 'previsto', refMonth: null });
  });

  it('decided_at 01/12 01:30Z é novembro em São Paulo: dezembro já conta', () => {
    const a = run([tx('2026-12-03', 80, 'MERCADO', 'alim')], { decisions: [decision({ decided_at: '2026-12-01T01:30:00Z' })] });
    expect(a.done[0]).toMatchObject({ state: 'economizando', refMonth: '2026-12' });
  });

  it('último mês fechado sem despesas → aguardando, economia do mês anterior com dados', () => {
    const a = run([tx('2026-11-03', 80, 'MERCADO', 'alim')], { decisions: [decision({ decided_at: '2026-10-20T12:00:00Z' })] });
    expect(a.done[0]).toMatchObject({ savings: 55.9, state: 'aguardando', refMonth: '2026-11' });
  });
});

describe('sem economia em dobro', () => {
  // ago–out: mercado 900 + iFood 600 por mês; novembro: só mercado 900.
  const txs = [
    ...['2026-08-10', '2026-09-10', '2026-10-10'].flatMap((d) => [tx(d, 900, 'MERCADO', 'alim'), tx(d, 600, 'IFOOD *REST', 'alim')]),
    tx('2026-11-10', 900, 'MERCADO', 'alim'),
  ];
  const base = (target_type: 'estabelecimento' | 'categoria', target_key: string, excludeTargetKeys: string[]) =>
    baselineFor({ txs, target_type, target_key, category_id: 'alim', excludeTargetKeys, subcategoryNames: {}, before: '2026-11-01' });
  const ifood = (decided_at: string) => decision({
    action: 'substituir', target_key: 'delivery:ifood', rule_id: 'delivery', category_id: 'alim', label: 'Ifood',
    baseline_monthly: base('estabelecimento', 'delivery:ifood', []), decided_at,
  });
  const alim = (decided_at: string, exclude: string[]) => decision({
    action: 'diminuir', target_type: 'categoria', target_key: 'alim', rule_id: 'diminuir', category_id: 'alim', label: 'Alimentação',
    baseline_monthly: base('categoria', 'alim', exclude), decided_at,
  });
  const opts = { month: '2026-11', today: '2026-12-10' };

  it('baselines', () => {
    expect(base('estabelecimento', 'delivery:ifood', [])).toBe(600);
    expect(base('categoria', 'alim', ['delivery:ifood'])).toBe(900);
    expect(base('categoria', 'alim', [])).toBe(1500);
  });

  it('iFood feito antes de Alimentação: 600, não 1.200', () => {
    const a = run(txs, { ...opts, decisions: [ifood('2026-10-31T10:00:00Z'), alim('2026-10-31T11:00:00Z', ['delivery:ifood'])] });
    expect(a.totalSavings).toBe(600);
  });

  it('Alimentação feito antes do iFood: 600, não 1.200', () => {
    const a = run(txs, { ...opts, decisions: [alim('2026-10-31T10:00:00Z', []), ifood('2026-10-31T11:00:00Z')] });
    expect(a.totalSavings).toBe(600);
  });
});
