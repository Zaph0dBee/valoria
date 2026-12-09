/** Sem acentos, minúsculas, espaços colapsados. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave estável de uma descrição: sem dígitos (datas, números) nem pontuação. */
export function descriptionKey(value: string): string {
  return normalizeText(value)
    .replace(/[\d\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Palavras de extrato que não identificam quem recebeu ou pagou. As de 1–2 letras já ficam
// fora do trecho da regra pelo tamanho; as listadas aqui também contam como genéricas.
const BANK_WORDS = new Set(
  ('pix ted doc tef compra compras pagamento pagto pag efetuado enviado enviada recebido recebida ' +
    'transferencia transf transferido transferida realizado realizada aprovado aprovada ' +
    'debito deb credito cred cartao visa elo master mastercard electron maestro ' +
    'estabelecimento parc parcela int nacional internacional ebn ' +
    'boleto conta saque deposito tarifa via com www help trip para pelo pela dos das ' +
    'mc mp pg ec no do da de em ao').split(' '),
);
const useful = (w?: string) => !!w && w.length >= 3 && !BANK_WORDS.has(w);
const NAME_LINKS = new Set(['da', 'de', 'do', 'das', 'dos']);

/**
 * Trecho sugerido para uma regra: a 1ª palavra que identifica o estabelecimento e a seguinte,
 * se também identificar ("uber eats", "maria da silva"). Sem nenhuma, a descrição inteira.
 */
export function ruleHint(description: string): string {
  const key = descriptionKey(description);
  const words = key.split(' ');
  const i = words.findIndex((w) => useful(w));
  if (i < 0) return key;
  const [first, next, after] = words.slice(i, i + 3);
  if (useful(next)) return `${first} ${next}`;
  if (NAME_LINKS.has(next) && useful(after)) return `${first} ${next} ${after}`;
  return first;
}

/** Só palavras de extrato ("Pix enviado", "Pagamento efetuado"); nomes curtos (C&A, BK) não são genéricos. */
export function isGeneric(description: string): boolean {
  const key = descriptionKey(description);
  return !key || key.split(' ').every((w) => BANK_WORDS.has(w));
}
