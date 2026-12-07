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
