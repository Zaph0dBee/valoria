'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { validateBillLink, writeError } from '@/lib/bill-link';
import { isMonthStart, LINK_MAX_DAYS, rankLinkCandidates } from '@/lib/planned-bills';

const IdSchema = z.string().uuid();
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida');

const BillSchema = z.object({
  profile_id: IdSchema,
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['despesa', 'receita']),
  amount: z.coerce.number().finite().positive(),
  day_of_month: z.coerce.number().int().min(1).max(31),
  starts_on: z.string().refine(isMonthStart, 'Início inválido: use mês e ano (AAAA-MM)'),
  category_id: IdSchema.nullable().optional(),
  subcategory_id: IdSchema.nullable().optional(),
});
const BillUpdateSchema = BillSchema.omit({ profile_id: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nenhum campo para atualizar');

type BillInput = z.infer<typeof BillSchema>;
type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

function refresh() {
  revalidatePath('/contas');
  revalidatePath('/transacoes');
}

async function validateBillRelations(
  supabase: SupabaseClient,
  userId: string,
  input: Pick<BillInput, 'profile_id' | 'kind' | 'category_id' | 'subcategory_id'>,
  allowArchivedProfile = false,
): Promise<string | null> {
  if (input.subcategory_id && !input.category_id) return 'Selecione uma categoria antes da subcategoria';
  const { data: profile, error } = await supabase
    .from('financial_profiles')
    .select('id, archived')
    .eq('id', input.profile_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return error.message;
  if (!profile) return 'Perfil não encontrado';
  if (profile.archived && !allowArchivedProfile) {
    return 'Este perfil está arquivado. Reative a empresa para cadastrar contas nela.';
  }
  if (input.category_id) {
    const { data: category, error: catError } = await supabase
      .from('categories')
      .select('id, kind, profile_id')
      .eq('id', input.category_id)
      .eq('user_id', userId)
      .eq('archived', false)
      .maybeSingle();
    if (catError) return catError.message;
    if (!category) return 'Categoria não encontrada';
    if (category.kind !== input.kind) return 'A categoria não corresponde ao tipo da conta';
    if (category.profile_id !== input.profile_id) return 'A categoria pertence a outro perfil';
    if (input.subcategory_id) {
      const { data: sub, error: subError } = await supabase
        .from('subcategories')
        .select('id')
        .eq('id', input.subcategory_id)
        .eq('category_id', input.category_id)
        .eq('user_id', userId)
        .eq('archived', false)
        .maybeSingle();
      if (subError) return subError.message;
      if (!sub) return 'Subcategoria não pertence à categoria selecionada';
    }
  }
  return null;
}

async function currentUser(supabase: SupabaseClient) {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function createPlannedBill(input: BillInput) {
  const parsed = BillSchema.safeParse(input);
  if (!parsed.success) return { error: 'Dados inválidos' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };

  const relationError = await validateBillRelations(supabase, user.id, parsed.data);
  if (relationError) return { error: relationError };

  const { error } = await supabase.from('recurring_transactions').insert({
    ...parsed.data,
    user_id: user.id,
    frequency: 'monthly',
    auto_generate: false,
  });
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const };
}

export async function updatePlannedBill(id: string, input: Partial<Omit<BillInput, 'profile_id'>>) {
  const parsedId = IdSchema.safeParse(id);
  const parsed = BillUpdateSchema.safeParse(input);
  if (!parsedId.success || !parsed.success) return { error: 'Dados inválidos' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };

  const { data: existing, error: existingError } = await supabase
    .from('recurring_transactions')
    .select('profile_id, kind, category_id, subcategory_id')
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .maybeSingle();
  if (existingError) return { error: existingError.message };
  if (!existing) return { error: 'Conta não encontrada' };

  const merged = {
    profile_id: existing.profile_id,
    kind: (parsed.data.kind ?? existing.kind) as 'despesa' | 'receita',
    category_id: parsed.data.category_id !== undefined ? parsed.data.category_id : existing.category_id,
    subcategory_id: parsed.data.subcategory_id !== undefined ? parsed.data.subcategory_id : existing.subcategory_id,
  };
  // Conta de empresa arquivada continua editável; só não nasce nova nela.
  const relationError = await validateBillRelations(supabase, user.id, merged, true);
  if (relationError) return { error: relationError };

  const { error } = await supabase
    .from('recurring_transactions')
    .update(parsed.data)
    .eq('id', parsedId.data)
    .eq('user_id', user.id);
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const };
}

export async function setPlannedBillActive(id: string, active: boolean) {
  const parsedId = IdSchema.safeParse(id);
  if (!parsedId.success) return { error: 'Conta inválida' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };
  const { error } = await supabase
    .from('recurring_transactions')
    .update({ active })
    .eq('id', parsedId.data)
    .eq('user_id', user.id);
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const };
}

export async function deletePlannedBill(id: string) {
  const parsedId = IdSchema.safeParse(id);
  if (!parsedId.success) return { error: 'Conta inválida' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };
  const { error } = await supabase
    .from('recurring_transactions')
    .delete()
    .eq('id', parsedId.data)
    .eq('user_id', user.id);
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const };
}

const OccurrenceSchema = z.object({ rule_id: IdSchema, occurrence_date: DateSchema });

export async function listLinkCandidates(input: { rule_id: string; occurrence_date: string }) {
  const parsed = OccurrenceSchema.safeParse(input);
  if (!parsed.success) return { error: 'Dados inválidos' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };

  const { data: bill, error: billError } = await supabase
    .from('recurring_transactions')
    .select('profile_id, kind, amount')
    .eq('id', parsed.data.rule_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (billError) return { error: billError.message };
  if (!bill) return { error: 'Conta não encontrada' };

  const d = new Date(`${parsed.data.occurrence_date}T12:00:00Z`);
  const shift = (days: number) => new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const { data: txs, error } = await supabase
    .from('transactions')
    .select('id, occurred_on, amount, description')
    .eq('user_id', user.id)
    .eq('profile_id', bill.profile_id)
    .eq('kind', bill.kind)
    .is('recurring_rule_id', null)
    .gte('occurred_on', shift(-LINK_MAX_DAYS))
    .lte('occurred_on', shift(LINK_MAX_DAYS))
    .order('occurred_on')
    .limit(2000);
  if (error) return { error: error.message };

  const candidates = rankLinkCandidates(
    (txs ?? []).map((t) => ({ ...t, amount: Number(t.amount) })),
    { date: parsed.data.occurrence_date, amount: Number(bill.amount) },
  ).slice(0, 10);
  return { candidates };
}

export async function linkTransactionToBill(input: {
  transaction_id: string;
  rule_id: string;
  occurrence_date: string;
}) {
  const parsed = OccurrenceSchema.extend({ transaction_id: IdSchema }).safeParse(input);
  if (!parsed.success) return { error: 'Dados inválidos' };
  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: 'Não autenticado' };

  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .select('profile_id, kind, occurred_on, recurring_rule_id')
    .eq('id', parsed.data.transaction_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (txError) return { error: txError.message };
  if (!tx) return { error: 'Lançamento não encontrado' };
  if (tx.recurring_rule_id) return { error: 'Este lançamento já está ligado a uma conta' };

  const linkError = await validateBillLink(
    supabase,
    user.id,
    {
      profile_id: tx.profile_id,
      kind: tx.kind,
      occurred_on: tx.occurred_on,
      recurring_rule_id: parsed.data.rule_id,
      recurring_occurrence_date: parsed.data.occurrence_date,
    },
    parsed.data.transaction_id,
  );
  if (linkError) return { error: linkError };

  const { data: updated, error } = await supabase
    .from('transactions')
    .update({
      recurring_rule_id: parsed.data.rule_id,
      recurring_occurrence_date: parsed.data.occurrence_date,
    })
    .eq('id', parsed.data.transaction_id)
    .eq('user_id', user.id)
    .is('recurring_rule_id', null) // evita mover um vínculo feito por outra aba
    .select('id');
  if (error) return { error: writeError(error) };
  if (!updated?.length) return { error: 'Este lançamento já está ligado a uma conta' };
  refresh();
  revalidatePath('/dashboard');
  return { ok: true as const };
}
