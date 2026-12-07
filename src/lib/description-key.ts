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

// Palavras de extrato que não identificam quem recebeu ou pagou.
const BANK_WORDS = new Set(
  'pix ted doc tef compra compras pagamento pagto pag efetuado enviado enviada recebido recebida transferencia transf debito credito cartao boleto conta saque deposito tarifa via com www help trip para pelo pela dos das'.split(' '),
);

/** Trecho sugerido para uma regra: a 1ª palavra que identifica o estabelecimento. */
export function ruleHint(description: string): string {
  const key = descriptionKey(description);
  return key.split(' ').find((w) => w.length >= 3 && !BANK_WORDS.has(w)) ?? key;
}
