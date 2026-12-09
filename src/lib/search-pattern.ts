import { normalizeText } from './description-key';

// Maiúsculas acentuadas também: em banco com locale "C", o ~* só ignora a caixa no ASCII.
const VARIANTS: Record<string, string> = {
  a: 'aáàâãäAÁÀÂÃÄ',
  e: 'eéèêëEÉÈÊË',
  i: 'iíìîïIÍÌÎÏ',
  o: 'oóòôõöOÓÒÔÕÖ',
  u: 'uúùûüUÚÙÛÜ',
  c: 'cçCÇ',
  n: 'nñNÑ',
};

/**
 * Regex para o ~* do Postgres que acha `term` sem ligar para acento nem caixa:
 * "farmacia" acha "Farmácia" e "farmácia" acha "FARMACIA". Não precisa da extensão unaccent.
 */
export function accentInsensitivePattern(term: string): string {
  return normalizeText(term)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[aeioucn]/g, (letter) => `[${VARIANTS[letter]}]`);
}
