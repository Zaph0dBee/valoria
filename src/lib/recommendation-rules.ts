import { normalizeText } from './description-key';

export type RuleAction = 'substituir' | 'cortar';
export type RecRule = { id: string; action: RuleAction; label: string; text: string; patterns: string[] };

export const RECOMMENDATION_RULES: RecRule[] = [
  {
    id: 'app-transporte', action: 'substituir', label: 'App de transporte',
    text: 'Ônibus, metrô ou caminhada',
    patterns: ['uber', '99', '99app', 'cabify', 'indrive'],
  },
  {
    id: 'delivery', action: 'substituir', label: 'Delivery',
    text: 'Cozinhar em casa ou levar marmita',
    patterns: ['ifood', 'ifd', 'rappi', 'ze delivery', 'aiqfome'],
  },
  {
    id: 'streaming', action: 'cortar', label: 'Streaming',
    text: 'Se não usa toda semana, cancele',
    patterns: [
      'netflix', 'spotify', 'deezer', 'prime video', 'amazon prime', 'disney', 'hbo', 'hbo max', 'max com',
      'globoplay', 'paramount', 'youtube premium', 'apple com bill', 'crunchyroll',
    ],
  },
  {
    id: 'clubes', action: 'cortar', label: 'Clube de assinatura',
    text: 'Só vale se o desconto passa do preço; senão, cancele',
    patterns: ['clube ifood', 'uber one', 'rappi prime', 'meli mais', 'ifood clube'],
  },
  {
    id: 'tarifas', action: 'cortar', label: 'Tarifa bancária',
    text: 'Conta digital sem tarifa resolve',
    patterns: ['tarifa', 'cesta de servicos', 'cesta tarifa', 'tarifa cesta', 'anuidade', 'manutencao conta'],
  },
  {
    id: 'juros', action: 'cortar', label: 'Juros e multas',
    text: 'Pague em dia ou renegocie a dívida',
    patterns: ['juros', 'iof', 'multa', 'mora', 'encargos'],
  },
];

// Dígitos mantidos de propósito ("99"); descriptionKey os tiraria.
const words = (s: string) => normalizeText(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function matchRecommendationRule(description: string) {
  const text = ` ${words(description)} `;
  let best: { rule: RecRule; pattern: string; n: number } | null = null;
  for (const rule of RECOMMENDATION_RULES) {
    for (const pattern of rule.patterns) {
      const n = pattern.split(' ').length;
      if (text.includes(` ${pattern} `) && (!best || n > best.n)) best = { rule, pattern, n };
    }
  }
  if (!best) return null;
  const label = best.pattern.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return { rule: best.rule, pattern: best.pattern, targetKey: `${best.rule.id}:${best.pattern}`, label };
}

const ESSENTIAL = new Set(
  [
    'Aluguel / Financiamento', 'Condomínio', 'IPTU', 'IPVA', 'Parcelas do Carro', 'Seguro',
    'Mensalidade / Escola', 'Material Escolar', 'Remédios', 'Plano de Saúde', 'Impostos',
    'Parcelas de Empréstimos', 'Pensão',
  ].map(normalizeText),
);

export const isEssentialSubcategory = (name: string) => ESSENTIAL.has(normalizeText(name));
