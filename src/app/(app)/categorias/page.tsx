import { createClient } from '@/lib/supabase/server';
import { CategoriesClient } from './categories-client';
import { getProfileContext } from '@/lib/profile-context';
import { ChooseProfile } from '@/components/choose-profile';

export default async function CategoriasPage() {
  const supabase = await createClient();
  const profileCtx = await getProfileContext();
  const profileId = profileCtx.active.mode === 'profile' ? profileCtx.active.profileId : null;

  const [catRes, subRes, reserveRes, ruleRes] = profileId
    ? await Promise.all([
        supabase
          .from('categories')
          .select('id, name, kind, color, sort_order, group, planned_amount, recurrence, day_of_month, expense_nature, include_in_budget, planning_notes, default_reserve_id, is_tax, exclude_from_result')
          .eq('archived', false)
          .eq('profile_id', profileId)
          .order('kind')
          .order('sort_order')
          .throwOnError(),
        supabase
          .from('subcategories')
          .select('id, category_id, name, sort_order, group_override, planned_amount, recurrence, day_of_month, expense_nature, include_in_budget, planning_notes, default_reserve_id, categories!inner(profile_id)')
          .eq('archived', false)
          .eq('categories.profile_id', profileId)
          .order('sort_order')
          .throwOnError(),
        supabase
          .from('reserves')
          .select('id, name')
          .eq('archived', false)
          .order('name')
          .throwOnError(),
        supabase
          .from('category_rules')
          .select('id, pattern, categories(name), subcategories(name)')
          .eq('profile_id', profileId)
          .order('pattern')
          .throwOnError(),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-1">estrutura</p>
        <h1 className="font-display text-4xl tracking-tight">Categorias</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Organize sua estrutura e defina valores, recorrências e regras de planejamento. O realizado vem dos lançamentos.
        </p>
      </div>

      {profileId ? (
        <CategoriesClient
          categories={catRes.data ?? []}
          subcategories={subRes.data ?? []}
          reserves={reserveRes.data ?? []}
          rules={(ruleRes.data ?? []).map((r) => ({
            id: r.id,
            pattern: r.pattern,
            category_name: [
              (r.categories as { name: string } | null)?.name,
              (r.subcategories as { name: string } | null)?.name,
            ].filter(Boolean).join(' › '),
          }))}
          profileId={profileId}
          isCompany={profileCtx.activeProfile?.kind === 'pj'}
        />
      ) : (
        <ChooseProfile
          message="Escolha um perfil para ver e editar categorias."
          profiles={profileCtx.activeProfiles}
        />
      )}
    </div>
  );
}
