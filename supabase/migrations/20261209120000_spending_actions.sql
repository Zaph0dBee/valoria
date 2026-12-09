-- ============================================================================
-- Recomendações: decisões "Feito/Mantenho" (Substituir / Diminuir / Cortar).
-- Só adiciona: tabela nova, sem mexer em dados nem em objetos existentes. Idempotente.
-- ============================================================================

create table if not exists public.spending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.financial_profiles(id) on delete cascade,
  action text not null check (action in ('substituir', 'diminuir', 'cortar')),
  target_type text not null check (target_type in ('estabelecimento', 'categoria')),
  target_key text not null check (char_length(target_key) between 1 and 200),
  rule_id text not null check (char_length(rule_id) between 1 and 100),
  category_id uuid references public.categories(id) on delete set null,
  label text not null check (char_length(label) between 1 and 200),
  status text not null check (status in ('feito', 'mantenho')),
  baseline_monthly numeric(12,2),
  decided_at timestamptz not null default now(),
  unique (profile_id, action, target_type, target_key)
);

create index if not exists idx_spending_actions_user on public.spending_actions(user_id);
create index if not exists idx_spending_actions_category on public.spending_actions(category_id);

alter table public.spending_actions enable row level security;

drop policy if exists "spending_actions: dono tudo" on public.spending_actions;
create policy "spending_actions: dono tudo" on public.spending_actions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Perfil do próprio usuário e não arquivado: reusa a validação das outras tabelas.
-- Só em profile_id/user_id: o "set null" de category_id ao apagar categoria não revalida.
drop trigger if exists trg_10_validate_profile_relations on public.spending_actions;
create trigger trg_10_validate_profile_relations
before insert or update of profile_id, user_id on public.spending_actions
for each row execute function public.validate_profile_relations();
