import Papa from 'papaparse';
import type { ParsedRow } from '@/actions/imports';
import { parseMoney } from '@/lib/money';

/*
 * Lê extratos em CSV de qualquer banco. As colunas são descobertas pelo
 * CONTEÚDO (qual coluna tem datas, qual tem valores, qual tem texto); o nome
 * do cabeçalho, quando existe, só desempata (ex.: separar Valor de Saldo).
 * Aceita linhas de título antes da tabela, rodapés, qualquer separador e
 * arquivos sem cabeçalho.
 */

const DESC_KEYS = ['descricao', 'description', 'historico', 'memo', 'estabelecimento', 'title', 'titulo', 'lancamento', 'detalhe', 'detalhes', 'complemento', 'favorecido', 'beneficiario', 'nome'];
const AMOUNT_KEYS = ['valor', 'value', 'amount', 'montante', 'quantia'];
const DEBIT_KEYS = ['debito', 'debitos', 'debit', 'saida', 'saidas'];
const CREDIT_KEYS = ['credito', 'creditos', 'credit', 'entrada', 'entradas'];
const BALANCE_KEYS = ['saldo', 'saldos', 'balance'];
const DELIMITERS = [';', ',', '\t', '|'];
const SIGN_IN = new Set(['c', 'cr', 'credito', 'credit', 'entrada']);
const SIGN_OUT = new Set(['d', 'db', 'debito', 'debit', 'saida']);
// Linhas de saldo/total (testadas já normalizadas). Só a palavra "saldo" (ou "S A L D O"), "balance" sozinho e
// "total" sozinho, com ":" ou com o que um total diz: "SAL DO MAR", "BALANCE ACADEMIA" e "TOTAL ATACADO" são lojas.
const BALANCE_LINE =
  /^(saldo|s a l d o)\b|^balance\s*(:|$)|^total\s*(:|$|(geral|do dia|do periodo|do mes|da fatura|de entradas|de saidas|(de )?creditos|(de )?debitos)\b)/;

function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

/** "Data Lançamento" → ['data', 'lancamento'] — casa por palavra, não pelo texto inteiro. */
function headerHas(header: string | undefined, keys: string[]): boolean {
  if (!header) return false;
  const words = normalize(header).split(/[^a-z]+/);
  return keys.some((k) => words.includes(k));
}

type DateParts = [number, number, number]; // [a, b, ano] — a/b ainda sem saber dia ou mês

function dateParts(raw: string | undefined): { parts: DateParts; isoOrder: boolean } | null {
  const s = (raw ?? '').trim();
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/);
  if (iso) return { parts: [Number(iso[3]), Number(iso[2]), Number(iso[1])], isoOrder: true };
  const br = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:$|\s)/);
  if (!br) return null;
  const year = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3]);
  const a = Number(br[1]);
  const b = Number(br[2]);
  if (a < 1 || b < 1 || a > 31 || b > 31 || (a > 12 && b > 12)) return null;
  return { parts: [a, b, year], isoOrder: false };
}

/** monthFirst: a coluna inteira está em mm/dd (exportação americana). */
function toIsoDate(raw: string | undefined, monthFirst: boolean): string | null {
  const p = dateParts(raw);
  if (!p) return null;
  const [a, b, year] = p.parts;
  const [day, month] = p.isoOrder || !monthFirst ? [a, b] : [b, a];
  if (month > 12 || day > 31 || year < 1900 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Valor com sinal. Entende também "150,00 D", "150,00C", "(150,00)" e "R$ -10,00". */
function parseAmount(raw: string | undefined): number | null {
  let s = (raw ?? '').trim();
  if (!s) return null;
  let sign = 1;
  const suffix = s.match(/^(.*?)\s*([CD])$/i);
  if (suffix) {
    s = suffix[1];
    if (suffix[2].toUpperCase() === 'D') sign = -1;
  }
  const paren = s.match(/^\((.*)\)$/);
  if (paren) {
    s = paren[1];
    sign = -1;
  }
  if (s.endsWith('-')) {
    s = s.slice(0, -1);
    sign = -1;
  }
  const v = parseMoney(s);
  return v == null ? null : sign * v;
}

const hasCents = (s: string) => /[.,]\d{2}\s*[CD]?\)?-?$/i.test(s.trim());
const words = (s: string) => (s.match(/[a-zà-ú]{3,}/gi) ?? []).length;

type Layout = {
  dateCol: number;
  monthFirst: boolean;
  dataRows: string[][];
  header: string[];
};

/** Acha a coluna de datas e as linhas que são lançamentos (têm data nela). */
function findLayout(table: string[][]): Layout | null {
  const width = Math.max(0, ...table.map((r) => r.length));
  let dateCol = -1;
  let best = 0;
  for (let c = 0; c < width; c++) {
    const n = table.filter((r) => dateParts(r[c])).length;
    if (n > best) [best, dateCol] = [n, c];
  }
  if (dateCol < 0) return null;

  const dates = table.map((r) => dateParts(r[dateCol])).filter((d) => d && !d.isoOrder);
  const monthFirst =
    dates.some((d) => d!.parts[1] > 12) && !dates.some((d) => d!.parts[0] > 12);

  const firstData = table.findIndex((r) => toIsoDate(r[dateCol], monthFirst));
  const dataRows = table.filter((r) => toIsoDate(r[dateCol], monthFirst));
  // Cabeçalho = última linha "cheia" antes do primeiro lançamento.
  const header =
    table
      .slice(0, firstData)
      .reverse()
      .find((r) => r.filter((c) => c.trim()).length >= 2) ?? [];
  return { dateCol, monthFirst, dataRows, header };
}

function extract(table: string[][]): { rows: ParsedRow[]; error?: string } {
  const layout = findLayout(table);
  if (!layout) {
    return { rows: [], error: 'Não encontramos uma coluna de datas no arquivo (ex.: 05/11/2026 ou 2026-11-05).' };
  }
  const { dateCol, monthFirst, dataRows, header } = layout;
  const width = Math.max(...dataRows.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, c) => c).filter((c) => c !== dateCol);
  const cells = (c: number) => dataRows.map((r) => (r[c] ?? '').trim()).filter(Boolean);

  // Coluna de sinal: só C/D, Crédito/Débito, +/-.
  const signCol = cols.find((c) => {
    const v = cells(c).map(normalize);
    return v.length > 0 && v.every((x) => SIGN_IN.has(x) || SIGN_OUT.has(x));
  });

  // Colunas de valor: quase tudo é número e tem centavos (descarta nº de documento) ou o cabeçalho diz que é valor.
  const moneyCols = cols.filter((c) => {
    if (c === signCol || headerHas(header[c], BALANCE_KEYS)) return false;
    const v = cells(c);
    if (!v.length) return false;
    const numeric = v.filter((x) => parseAmount(x) != null).length;
    const named = headerHas(header[c], [...AMOUNT_KEYS, ...DEBIT_KEYS, ...CREDIT_KEYS]);
    return numeric / v.length >= 0.9 && (named || v.filter(hasCents).length / v.length >= 0.5);
  });

  const debitCol = moneyCols.find((c) => headerHas(header[c], DEBIT_KEYS));
  const creditCol = moneyCols.find((c) => headerHas(header[c], CREDIT_KEYS));
  const amountCol =
    moneyCols.find((c) => headerHas(header[c], AMOUNT_KEYS) && c !== debitCol && c !== creditCol) ??
    (debitCol == null && creditCol == null ? moneyCols[0] : undefined);
  if (amountCol == null && debitCol == null && creditCol == null) {
    return { rows: [], error: 'Não encontramos uma coluna de valores no arquivo (ex.: -120,50 ou 1.500,00).' };
  }

  // Descrição: colunas com nome de descrição (juntas, ex. Histórico + Descrição) ou a coluna com mais texto.
  const textCols = cols.filter((c) => c !== signCol && !moneyCols.includes(c) && !headerHas(header[c], BALANCE_KEYS));
  let descCols = textCols.filter((c) => headerHas(header[c], DESC_KEYS));
  if (!descCols.length) {
    const scored = textCols.map((c) => ({ c, score: cells(c).reduce((s, x) => s + words(x), 0) }));
    const top = scored.sort((a, b) => b.score - a.score)[0];
    descCols = top && top.score > 0 ? [top.c] : [];
  }

  const rows: ParsedRow[] = [];
  for (const r of dataRows) {
    const occurred_on = toIsoDate(r[dateCol], monthFirst)!;
    const parts = descCols.map((c) => (r[c] ?? '').trim()).filter(Boolean);
    const description = [...new Set(parts)].join(' - ').replace(/\s+/g, ' ');
    if (BALANCE_LINE.test(normalize(description))) continue;

    let value: number;
    if (amountCol != null) {
      value = parseAmount(r[amountCol]) ?? 0;
    } else {
      // Débito e crédito em colunas separadas; o débito pode vir com ou sem sinal.
      const credit = Math.abs(creditCol != null ? parseAmount(r[creditCol]) ?? 0 : 0);
      const debit = Math.abs(debitCol != null ? parseAmount(r[debitCol]) ?? 0 : 0);
      value = credit > 0 ? credit : -debit;
    }
    if (signCol != null) {
      const s = normalize(r[signCol] ?? '');
      if (SIGN_OUT.has(s)) value = -Math.abs(value);
      else if (SIGN_IN.has(s)) value = Math.abs(value);
    }
    if (value === 0) continue;

    rows.push({
      occurred_on,
      amount: Math.abs(value),
      kind: value > 0 ? 'receita' : 'despesa',
      description: (description || 'Sem descrição').slice(0, 200),
    });
  }
  return { rows };
}

export function parseCSV(csvText: string): {
  rows: ParsedRow[];
  errors: string[];
} {
  // Testa cada separador e fica com o que reconhece mais lançamentos.
  let best: { rows: ParsedRow[]; error?: string } = { rows: [] };
  for (const delimiter of DELIMITERS) {
    const table = Papa.parse<string[]>(csvText, { delimiter, skipEmptyLines: true }).data;
    const attempt = extract(table);
    // Sem lançamentos em nenhum: mostra o erro mais específico (achou datas, faltou valor).
    const moreSpecific = !best.error || (attempt.error && !attempt.error.includes('datas'));
    if (attempt.rows.length > best.rows.length || (!best.rows.length && !attempt.rows.length && moreSpecific)) best = attempt;
  }

  if (best.rows.length) return { rows: best.rows, errors: [] };
  return { rows: [], errors: [best.error ?? 'Nenhum lançamento encontrado no arquivo.'] };
}
