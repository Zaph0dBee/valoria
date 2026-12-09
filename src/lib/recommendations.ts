import { formatMoney } from './format';
import { isEssentialSubcategory, matchRecommendationRule, type RuleMatch } from './recommendation-rules';
import { shiftMonth } from './report-period';

export type RecAction = 'substituir' | 'diminuir' | 'cortar';
export type TargetType = 'estabelecimento' | 'categoria';
export type RecTx = { id: string; occurred_on: string; amount: number; kind: string; description: string;
  category_id: string | null; subcategory_id: string | null; recurring_rule_id: string | null };
export type RecCategory = { id: string; name: string; is_tax: boolean; exclude_from_result: boolean; planned: number };
export type RecDecision = { action: RecAction; target_type: TargetType; target_key: string; rule_id: string;
  category_id: string | null; label: string; status: 'feito' | 'mantenho'; baseline_monthly: number | null; decided_at: string };
export type Recommendation = { action: RecAction; target_type: TargetType; target_key: string; rule_id: string;
  category_id: string | null; label: string; text: string; total: number; count: number; txIds: string[];
  returned: boolean };            // true = já foi "feito" e voltou
export type DoneView = RecDecision & { savings: number | null; state: 'economizando' | 'aguardando' | 'voltou' | 'previsto'; refMonth: string | null };
export type Analysis = { recommendations: Recommendation[]; done: DoneView[]; totalSavings: number };

const BASE_MONTHS = 3;
const DIMINUIR_FACTOR = 1.3;
const DIMINUIR_MIN_DIFF = 5000; // centavos
const DIMINUIR_MIN_DATA_MONTHS = 2;

// Tudo em centavos por dentro, para não acumular erro de ponto flutuante.
const cents = (n: number) => Math.round(n * 100);
const reais = (c: number) => c / 100;
const monthOf = (date: string) => date.slice(0, 7);
// decided_at é timestamp UTC; o mês da decisão é o de São Paulo (01/12 01:30Z ainda é novembro lá).
const SP_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const decidedMonth = (ts: string) => SP_DATE.format(new Date(ts)).slice(0, 7);

type Row = RecTx & { month: string; match: RuleMatch | null; key: string | null; essential: boolean };

function prepare(txs: RecTx[], subcategoryNames: Record<string, string>): Row[] {
  return txs.filter((t) => t.kind === 'despesa').map((t) => {
    const match = matchRecommendationRule(t.description);
    const sub = t.subcategory_id ? subcategoryNames[t.subcategory_id] : undefined;
    return { ...t, month: monthOf(t.occurred_on), match, key: match?.targetKey ?? null, essential: !!sub && isEssentialSubcategory(sub) };
  });
}

const sumCents = (rows: Row[]) => rows.reduce((s, r) => s + cents(r.amount), 0);

function targetFilter(type: TargetType, key: string, excluded: Set<string>): (r: Row) => boolean {
  if (type === 'estabelecimento') return (r) => r.key === key;
  // Diminuir: sem essenciais, sem conta prevista e sem alvos que já têm o próprio "feito" (decisão 5).
  return (r) => r.category_id === key && !r.essential && r.recurring_rule_id === null && !(r.key !== null && excluded.has(r.key));
}

/** Média (centavos) nos meses com dados entre os 3 anteriores a `month`. */
function averageBefore(rows: Row[], match: (r: Row) => boolean, month: string) {
  const dataMonths = new Set(rows.map((r) => r.month));
  const months = Array.from({ length: BASE_MONTHS }, (_, i) => shiftMonth(month, -(i + 1))).filter((m) => dataMonths.has(m));
  if (months.length === 0) return null;
  return { avg: Math.round(sumCents(rows.filter((r) => months.includes(r.month) && match(r))) / months.length), months: months.length };
}

export function baselineFor(input: { txs: RecTx[]; target_type: TargetType; target_key: string; category_id: string | null;
  excludeTargetKeys: string[]; subcategoryNames: Record<string, string>; before: string /* YYYY-MM-DD */ }): number | null {
  const rows = prepare(input.txs, input.subcategoryNames);
  const base = averageBefore(rows, targetFilter(input.target_type, input.target_key, new Set(input.excludeTargetKeys)), monthOf(input.before));
  return base ? reais(base.avg) : null;
}

function diminuir(rows: Row[], cat: RecCategory, month: string, feitoKeys: Set<string>) {
  const match = targetFilter('categoria', cat.id, feitoKeys);
  const inMonth = rows.filter((r) => r.month === month && match(r));
  const spend = sumCents(inMonth);
  // Gatilhos e texto julgam só o gasto fora de alvos de regra (eles têm recomendação própria, decisão 5).
  const outside = (r: Row) => match(r) && r.key === null;
  const outsideSpend = sumCents(inMonth.filter((r) => r.key === null));
  const outsideBase = averageBefore(rows, outside, month);
  const hasBase = outsideBase !== null && outsideBase.months >= DIMINUIR_MIN_DATA_MONTHS && outsideBase.avg > 0;
  const planned = cents(cat.planned);
  let text: string | null = null;
  if (hasBase && outsideSpend >= outsideBase.avg * DIMINUIR_FACTOR && outsideSpend - outsideBase.avg >= DIMINUIR_MIN_DIFF) {
    text = `Nos gastos do dia a dia, você gastou ${formatMoney(reais(outsideSpend - outsideBase.avg))} a mais que o seu normal (${formatMoney(reais(outsideBase.avg))}/mês)`;
  } else if (planned > 0 && outsideSpend > planned) {
    text = `Nos gastos do dia a dia, você gastou ${formatMoney(reais(outsideSpend - planned))} acima do planejado (${formatMoney(reais(planned))})`;
  }
  return text === null ? null : { text, rows: inMonth, spend };
}

const decisionKey = (d: { action: RecAction; target_type: TargetType; target_key: string }) => `${d.action}|${d.target_type}|${d.target_key}`;

export function analyzeSpending(input: { txs: RecTx[]; categories: RecCategory[]; subcategoryNames: Record<string, string>;
  decisions: RecDecision[]; month: string /* YYYY-MM visto */; today: string /* YYYY-MM-DD */ }): Analysis {
  const { categories, decisions, month } = input;
  const rows = prepare(input.txs, input.subcategoryNames);
  const dataMonths = new Set(rows.map((r) => r.month));
  const lastClosed = shiftMonth(monthOf(input.today), -1);
  const feito = decisions.filter((d) => d.status === 'feito');
  const feitoKeys = new Set(feito.filter((d) => d.target_type === 'estabelecimento').map((d) => d.target_key));
  const catById = new Map(categories.map((c) => [c.id, c]));

  const done: DoneView[] = feito.map((d) => {
    let refMonth: string | null = null;
    for (let m = lastClosed; m > decidedMonth(d.decided_at); m = shiftMonth(m, -1)) {
      if (dataMonths.has(m)) { refMonth = m; break; }
    }
    if (refMonth === null) return { ...d, savings: null, state: 'previsto', refMonth: null };
    let baseline = d.baseline_monthly === null ? null : cents(d.baseline_monthly);
    const inRef = rows.filter((r) => r.month === refMonth);
    let spend: number;
    let returned: boolean;
    if (d.target_type === 'estabelecimento') {
      spend = sumCents(inRef.filter((r) => r.key === d.target_key));
      returned = d.action === 'cortar' ? spend > 0 : baseline !== null && spend > 0 && spend >= baseline;
    } else {
      spend = sumCents(inRef.filter(targetFilter('categoria', d.target_key, feitoKeys)));
      // Alvo da categoria marcado "feito" depois: a base gravada ainda o inclui; tira para não contar em dobro.
      // Aproximação: a base do alvo cobre todas as categorias, então só pode subestimar a economia.
      if (baseline !== null) {
        const later = feito.filter((e) => e.target_type === 'estabelecimento' && e.category_id === d.target_key && e.decided_at > d.decided_at);
        baseline = Math.max(0, baseline - later.reduce((s, e) => s + cents(e.baseline_monthly ?? 0), 0));
      }
      const cat = catById.get(d.target_key);
      returned = !!cat && diminuir(rows, cat, refMonth, feitoKeys) !== null;
    }
    return {
      ...d,
      savings: baseline === null ? null : reais(Math.max(0, baseline - spend)),
      state: returned ? 'voltou' : refMonth !== lastClosed ? 'aguardando' : 'economizando',
      refMonth,
    };
  });

  const decisionByKey = new Map(decisions.map((d) => [decisionKey(d), d]));
  const doneByKey = new Map(done.map((d) => [decisionKey(d), d]));
  /** false = pendente, true = feito que voltou, null = oculta (mantenho ou feito). */
  const returnedFor = (k: string): boolean | null => {
    const d = decisionByKey.get(k);
    if (!d) return false;
    return d.status === 'feito' && doneByKey.get(k)?.state === 'voltou' ? true : null;
  };

  const recommendations: Recommendation[] = [];
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.month !== month || r.key === null) continue;
    const g = `${r.key}|${r.category_id ?? ''}`;
    const list = groups.get(g);
    if (list) list.push(r); else groups.set(g, [r]);
  }
  for (const g of groups.values()) {
    const { rule, targetKey, label } = g[0].match!;
    const target = { action: rule.action, target_type: 'estabelecimento' as const, target_key: targetKey };
    const returned = returnedFor(decisionKey(target));
    if (returned === null) continue;
    recommendations.push({ ...target, rule_id: rule.id, category_id: g[0].category_id, label, text: rule.text,
      total: reais(sumCents(g)), count: g.length, txIds: g.map((r) => r.id), returned });
  }
  for (const c of categories) {
    if (c.is_tax || c.exclude_from_result) continue;
    const dim = diminuir(rows, c, month, feitoKeys);
    if (!dim) continue;
    const target = { action: 'diminuir' as const, target_type: 'categoria' as const, target_key: c.id };
    const returned = returnedFor(decisionKey(target));
    if (returned === null) continue;
    recommendations.push({ ...target, rule_id: 'diminuir', category_id: c.id, label: c.name, text: dim.text,
      total: reais(dim.spend), count: dim.rows.length, txIds: dim.rows.map((r) => r.id), returned });
  }
  recommendations.sort((a, b) => b.total - a.total);

  const totalSavings = reais(done.reduce((s, d) => s + (d.savings === null ? 0 : cents(d.savings)), 0));
  return { recommendations, done, totalSavings };
}
