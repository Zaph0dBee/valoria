'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { todayISO } from '@/lib/format';
import { shiftMonth } from '@/lib/report-period';
import { baselineFor, type RecAction, type TargetType } from '@/lib/recommendations';
import { loadExpenses, loadSubcategories } from '@/lib/recommendations-data';
import { ruleForTargetKey } from '@/lib/recommendation-rules';

const DecisionSchema = z.object({
  profile_id: z.string().uuid(),
  action: z.enum(['substituir', 'diminuir', 'cortar']),
  target_type: z.enum(['estabelecimento', 'categoria']),
  target_key: z.string().trim().min(1).max(200),
  rule_id: z.string().trim().min(1).max(100),
  category_id: z.string().uuid().nullable(),
  status: z.enum(['feito', 'mantenho']),
});

export async function decideRecommendation(input: {
  profile_id: string;
  action: RecAction;
  target_type: TargetType;
  target_key: string;
  rule_id: string;
  category_id: string | null;
  label: string;
  status: 'feito' | 'mantenho';
}): Promise<{ ok: true } | { error: string }> {
  const parsed = DecisionSchema.safeParse(input);
  if (!parsed.success) return { error: 'Recomendação inválida' };
  const d = parsed.data;

  // Alvo e regra conferidos aqui; o nome mostrado também sai do servidor (o label do cliente é ignorado).
  let label: string | null = null;
  if (d.target_type === 'estabelecimento') {
    const match = ruleForTargetKey(d.target_key);
    if (!match || match.rule.id !== d.rule_id || match.rule.action !== d.action) return { error: 'Recomendação inválida' };
    label = match.label;
  } else if (d.action !== 'diminuir' || d.rule_id !== 'diminuir' || d.target_key !== d.category_id) {
    return { error: 'Recomendação inválida' };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Não autenticado' };

  const { data: profile, error: profileError } = await supabase
    .from('financial_profiles')
    .select('id, archived')
    .eq('id', d.profile_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (profileError) return { error: profileError.message };
  if (!profile) return { error: 'Perfil não encontrado' };
  if (profile.archived) return { error: 'Este perfil está arquivado' };

  if (d.category_id) {
    const { data: category, error: catError } = await supabase
      .from('categories')
      .select('id, name, kind, archived')
      .eq('id', d.category_id)
      .eq('user_id', user.id)
      .eq('profile_id', d.profile_id)
      .maybeSingle();
    if (catError) return { error: catError.message };
    if (!category) return { error: 'Categoria inválida para este perfil' };
    if (d.target_type === 'categoria') {
      if (category.archived || category.kind !== 'despesa') return { error: 'Categoria inválida para este perfil' };
      label = category.name;
    }
  }
  if (label === null) return { error: 'Recomendação inválida' };

  // Média de antes calculada aqui, com os lançamentos do banco (nunca vem do cliente).
  let baseline: number | null = null;
  if (d.status === 'feito') {
    try {
      const today = todayISO();
      const [txs, { names }, feitos] = await Promise.all([
        loadExpenses(supabase, user.id, d.profile_id, `${shiftMonth(today.slice(0, 7), -3)}-01`, today),
        loadSubcategories(supabase, d.profile_id),
        d.target_type === 'categoria'
          ? supabase
              .from('spending_actions')
              .select('target_key')
              .eq('user_id', user.id)
              .eq('profile_id', d.profile_id)
              .eq('target_type', 'estabelecimento')
              .eq('status', 'feito')
              .throwOnError()
              .then((r) => (r.data ?? []).map((x) => x.target_key))
          : Promise.resolve([] as string[]),
      ]);
      baseline = baselineFor({
        txs,
        target_type: d.target_type,
        target_key: d.target_key,
        category_id: d.category_id,
        excludeTargetKeys: feitos,
        subcategoryNames: names,
        before: today,
      });
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Erro ao calcular a média' };
    }
  }

  const { error } = await supabase.from('spending_actions').upsert(
    {
      user_id: user.id,
      profile_id: d.profile_id,
      action: d.action,
      target_type: d.target_type,
      target_key: d.target_key,
      rule_id: d.rule_id,
      category_id: d.category_id,
      label,
      status: d.status,
      baseline_monthly: baseline,
      decided_at: new Date().toISOString(),
    },
    { onConflict: 'profile_id,action,target_type,target_key' },
  );
  if (error) return { error: error.message };

  revalidatePath('/transacoes');
  revalidatePath('/dashboard');
  return { ok: true };
}
