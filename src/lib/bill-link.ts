import type { createClient } from '@/lib/supabase/server';
import { LINK_MAX_DAYS, monthEnd, monthKey, occurrenceDate } from '@/lib/planned-bills';

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type LinkInput = {
  profile_id: string;
  kind: 'receita' | 'despesa' | 'reserva' | 'transferencia';
  occurred_on: string;
  recurring_rule_id?: string | null;
  recurring_occurrence_date?: string | null;
};

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);

// Mesmas regras do import: conta do usuário e do perfil, ativa, mesmo tipo, data = ocorrência do mês,
// mês não pago por outro lançamento e pagamento a até 31 dias do vencimento.
export async function validateBillLink(
  supabase: SupabaseClient,
  userId: string,
  input: LinkInput,
  excludeTransactionId?: string,
): Promise<string | null> {
  const ruleId = input.recurring_rule_id;
  const date = input.recurring_occurrence_date;
  if (!ruleId !== !date) return 'Conta prevista incompleta';
  if (!ruleId || !date) return null;
  if (input.kind === 'transferencia') return 'Transferência não pode pagar conta prevista';

  const { data: bill, error } = await supabase
    .from('recurring_transactions')
    .select('id, name, kind, day_of_month, starts_on')
    .eq('id', ruleId)
    .eq('user_id', userId)
    .eq('profile_id', input.profile_id)
    .eq('active', true)
    .maybeSingle();
  if (error) return error.message;
  if (!bill || !bill.day_of_month) return 'Conta prevista não encontrada neste perfil';
  if (bill.kind !== input.kind) return `A conta ${bill.name} é de outro tipo (receita/despesa)`;
  if (
    occurrenceDate(
      { day_of_month: bill.day_of_month, starts_on: bill.starts_on },
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)),
    ) !== date
  ) {
    return `Data da conta ${bill.name} inválida`;
  }
  if (Math.abs(dayNumber(input.occurred_on) - dayNumber(date)) > LINK_MAX_DAYS) {
    return 'O pagamento precisa estar a até 31 dias do vencimento';
  }

  let paidQuery = supabase
    .from('transactions')
    .select('id')
    .eq('user_id', userId)
    .eq('recurring_rule_id', ruleId)
    .gte('recurring_occurrence_date', `${monthKey(date)}-01`)
    .lte('recurring_occurrence_date', monthEnd(date))
    .limit(1);
  if (excludeTransactionId) paidQuery = paidQuery.neq('id', excludeTransactionId);
  const { data: paid, error: paidError } = await paidQuery;
  if (paidError) return paidError.message;
  if (paid?.length) return `A conta ${bill.name} já está paga neste mês`;
  return null;
}

// 23505 = índice "uma ocorrência por conta por mês" (outra aba pagou no meio do caminho).
export function writeError(error: { code?: string; message: string }): string {
  return error.code === '23505' && error.message.includes('uq_transactions_recurring_month')
    ? 'Esta conta prevista já foi paga neste mês. Atualize a página.'
    : error.message;
}

