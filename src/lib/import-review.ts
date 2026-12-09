import type { ParsedRow } from '@/actions/imports';
import type { RowSuggestion } from '@/actions/suggestions';
import { descriptionKey, normalizeText, ruleHint } from './description-key';

/** Linha da tela de revisão: ParsedRow + estado só da interface. */
export type ReviewRow = ParsedRow & {
  /** A pessoa escolheu a categoria: sugestões não sobrescrevem. */
  touched?: boolean;
  origem?: 'regra' | 'historico' | null;
  /** Conta prevista encontrada; o vínculo vale enquanto recurring_rule_id estiver preenchido. */
  conta?: { rule_id: string; name: string; occurrence_date: string } | null;
  /** A pessoa desmarcou o vínculo com a conta: sugestões novas não re-marcam. */
  contaDismissed?: boolean;
  /** Texto do campo "Sempre usar…"; undefined = oculto. */
  ruleText?: string;
  /** Repete um lançamento já gravado: o servidor a descarta ao salvar. */
  duplicada?: boolean;
};

const noLink = { recurring_rule_id: null, recurring_occurrence_date: null, conta: null } as const;

/** Quase tudo entrou como receita: típico de fatura de cartão (compra vem positiva). */
export function looksLikeCardBill(rows: Pick<ReviewRow, 'kind'>[]): boolean {
  const flows = rows.filter((r) => r.kind === 'receita' || r.kind === 'despesa');
  if (flows.length < 5) return false;
  return flows.filter((r) => r.kind === 'receita').length / flows.length >= 0.8;
}

// "Fatura" seguida de cartão, bandeira ou emissor; "PAGAMENTO FATURA VIVO" é conta de consumo.
const CARD_WORDS =
  'cart(ao|oes)?|credito|visa|master(card)?|elo|amex|hiper(card)?|nubank|nu|itaucard|itau|bradescard|' +
  'santander|c6|inter|bb|ourocard|caixa|porto|xp|picpay|mercado ?pago|will';
const CARD_BILL = new RegExp(
  `\\bfatura( \\d+)*( (d[aeo]s? )?(${CARD_WORDS})\\b|$)|\\b(pag(amento|to)?|pgto) (de )?cartao (de )?credito\\b`,
);

/**
 * Pagamento da fatura do cartão: as compras já entram pela fatura, então não conta de novo.
 * "Fatura" sozinha (ou só com números/datas) ou seguida de cartão/bandeira/emissor, ou "pagamento cartão de crédito".
 */
export function isCardBillPayment(description: string): boolean {
  return CARD_BILL.test(normalizeText(description.replace(/[\p{P}\p{S}]+/gu, ' ')));
}

export function invertSigns(rows: ReviewRow[]): ReviewRow[] {
  return rows.map((r) => {
    if (r.kind === 'transferencia') return r;
    const flip = r.kind === 'receita' || r.kind === 'despesa';
    return {
      ...r,
      kind: flip ? (r.kind === 'receita' ? 'despesa' : 'receita') : r.kind,
      direction: r.direction === 'in' ? 'out' : 'in',
      category_id: null,
      subcategory_id: null,
      touched: false,
      origem: null,
      ruleText: undefined,
      contaDismissed: false,
      ...noLink,
    };
  });
}

/** Escolha manual na linha `index`; as não tocadas com mesmo tipo e chave recebem a mesma categoria. */
export function applyToSame(
  rows: ReviewRow[],
  index: number,
  category_id: string | null,
  subcategory_id: string | null = null,
): ReviewRow[] {
  const key = descriptionKey(rows[index].description);
  return rows.map((r, i) => {
    if (i === index) {
      const ruleText = category_id ? r.ruleText ?? ruleHint(rows[index].description) : undefined;
      return { ...r, category_id, subcategory_id, touched: true, origem: null, ruleText };
    }
    if (category_id && !r.touched && r.kind !== 'transferencia' && r.kind === rows[index].kind && descriptionKey(r.description) === key) {
      return { ...r, category_id, subcategory_id, origem: null };
    }
    return r;
  });
}

/** `sent`: linhas enviadas à sugestão; linhas cujo tipo mudou desde então ficam como estão. */
export function applySuggestions(rows: ReviewRow[], suggestions: RowSuggestion[], sent?: ReviewRow[]): ReviewRow[] {
  return rows.map((r, i) => {
    const s = suggestions[i];
    if (!s || (sent && sent[i]?.kind !== r.kind)) return r;
    if (r.kind === 'transferencia') return { ...r, duplicada: s.duplicada };
    if (s.transferencia && !r.touched) {
      // O outro perfil já lançou: ao salvar, a transferência casa com a gravada e não duplica.
      return {
        ...r,
        ...noLink,
        duplicada: s.duplicada,
        kind: 'transferencia',
        direction: r.kind === 'receita' ? 'in' : 'out',
        transfer_profile_id: s.transferencia.profile_id,
        transfer_reason: s.transferencia.reason,
        category_id: null,
        subcategory_id: null,
        origem: null,
        ruleText: undefined,
      };
    }
    // Vínculo desmarcado, ou mantido numa linha tocada, é decisão da pessoa: não mexe.
    const keepLink = r.contaDismissed || (r.touched && r.recurring_rule_id);
    const next: ReviewRow = {
      ...(keepLink
        ? r
        : s.conta
        ? { ...r, recurring_rule_id: s.conta.rule_id, recurring_occurrence_date: s.conta.occurrence_date, conta: { rule_id: s.conta.rule_id, name: s.conta.name, occurrence_date: s.conta.occurrence_date } }
        : { ...r, ...noLink }),
      duplicada: s.duplicada,
    };
    if (r.touched) return next;
    // Ligada a uma conta com categoria: a da conta vence a sugerida.
    const bill = s.conta?.category_id && next.recurring_rule_id === s.conta.rule_id ? s.conta : null;
    if (bill) return { ...next, category_id: bill.category_id, subcategory_id: bill.subcategory_id, origem: null };
    return { ...next, category_id: s.category_id, subcategory_id: s.category_id ? s.subcategory_id : null, origem: s.category_id ? s.origem : null };
  });
}
