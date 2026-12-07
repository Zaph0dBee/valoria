-- ============================================================================
-- Alimentar fácil: regras de categoria + vínculo de lançamento com conta prevista.
-- Só adiciona/relaxa: nenhum dado existente muda. Idempotente.
-- ============================================================================

-- 1) Regras "contém o texto -> categoria" (por perfil) --------------------------
create table if not exists public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.financial_profiles(id) on delete cascade,
  pattern text not null check (char_length(pattern) >= 2),
  category_id uuid not null references public.categories(id) on delete cascade,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (profile_id, pattern)
);

create index if not exists idx_category_rules_user on public.category_rules(user_id);
create index if not exists idx_category_rules_category on public.category_rules(category_id);

alter table public.category_rules enable row level security;

drop policy if exists "category_rules: dono tudo" on public.category_rules;
create policy "category_rules: dono tudo" on public.category_rules
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Sem trg_00_fill_default_profile: o perfil é obrigatório.
create or replace function public.validate_category_rule()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_ok boolean;
  v_sub_category uuid;
begin
  -- Sem mudar de categoria e sem subcategoria (ex.: FK set null ao apagar a
  -- subcategoria, ou categoria arquivada depois): não revalida, para não travar cascatas.
  if tg_op = 'UPDATE'
     and new.category_id = old.category_id
     and new.profile_id = old.profile_id
     and new.user_id = old.user_id
     and new.subcategory_id is null then
    return new;
  end if;

  select true into v_ok
  from public.categories c
  where c.id = new.category_id
    and c.user_id = new.user_id
    and c.profile_id = new.profile_id
    and c.archived = false;

  if v_ok is null then
    raise exception 'Categoria inválida para esta regra' using errcode = '23514';
  end if;

  if new.subcategory_id is not null then
    select s.category_id into v_sub_category
    from public.subcategories s
    where s.id = new.subcategory_id
      and s.user_id = new.user_id
      and s.archived = false;

    if v_sub_category is null or v_sub_category <> new.category_id then
      raise exception 'Subcategoria incompatível com a regra' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_category_rule on public.category_rules;
create trigger trg_validate_category_rule
before insert or update of category_id, subcategory_id, profile_id, user_id on public.category_rules
for each row execute function public.validate_category_rule();

-- 2) Conta prevista nasce sem gerar lançamento sozinha -------------------------
alter table public.recurring_transactions alter column auto_generate set default false;

-- 3) Vínculo lançamento <-> conta prevista: mesmo perfil e tipo, até 31 dias ----
create or replace function public.validate_transaction_recurring_relation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.recurring_rule_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.recurring_transactions r
    where r.id = new.recurring_rule_id
      and r.user_id = new.user_id
      and r.profile_id = new.profile_id
      and r.kind = new.kind
  ) then
    raise exception 'Conta prevista inválida para este lançamento' using errcode = '23514';
  end if;

  if abs(new.recurring_occurrence_date - new.occurred_on) > 31 then
    raise exception 'A data do lançamento está longe demais do vencimento' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_transaction_recurring_relation on public.transactions;
create trigger trg_validate_transaction_recurring_relation
before insert or update of recurring_rule_id, recurring_occurrence_date, occurred_on, profile_id, kind
on public.transactions
for each row execute function public.validate_transaction_recurring_relation();

-- 4) Uma ocorrência por mês (a data do lançamento pode diferir do vencimento) ---
alter table public.transactions
  drop constraint if exists transactions_recurring_rule_occurrence_key;

create unique index if not exists uq_transactions_recurring_month
  on public.transactions (recurring_rule_id, (date_trunc('month', recurring_occurrence_date::timestamp)))
  where recurring_rule_id is not null;

-- 5) Apagar a conta prevista solta os lançamentos (em vez de o FK deixar o par inconsistente)
create or replace function public.unlink_transactions_before_bill_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.transactions
  set recurring_rule_id = null, recurring_occurrence_date = null
  where recurring_rule_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_unlink_before_bill_delete on public.recurring_transactions;
create trigger trg_unlink_before_bill_delete
before delete on public.recurring_transactions
for each row execute function public.unlink_transactions_before_bill_delete();

-- 6) generate_recurring_transactions: "on conflict (rule, date)" exigia a constraint
-- removida acima; sem alvo, qualquer índice único vale. Resto idêntico à versão de
-- 20261125160314_financial_profiles.sql (a função segue sem uso pelo app).
create or replace function public.generate_recurring_transactions(
  target_year int,
  target_month int,
  include_manual boolean default false
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_month_start date;
  v_next_month date;
  v_month_end date;
  v_rule public.recurring_transactions%rowtype;
  v_occurrence date;
  v_step_days int;
  v_delta_days int;
  v_last_day int;
  v_row_count int;
  v_inserted int := 0;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;

  if target_year not between 2020 and 2100 or target_month not between 1 and 12 then
    raise exception 'Período inválido' using errcode = '22023';
  end if;

  v_month_start := make_date(target_year, target_month, 1);
  v_next_month := (v_month_start + interval '1 month')::date;
  v_month_end := v_next_month - 1;
  v_last_day := extract(day from v_month_end)::int;

  for v_rule in
    select *
    from public.recurring_transactions r
    where r.user_id = v_user_id
      and r.active = true
      and (r.auto_generate = true or include_manual = true)
      and r.starts_on < v_next_month
      and (r.ends_on is null or r.ends_on >= v_month_start)
    order by r.created_at, r.id
  loop
    if v_rule.frequency = 'monthly' then
      v_occurrence := make_date(
        target_year,
        target_month,
        least(coalesce(v_rule.day_of_month, extract(day from v_rule.starts_on)::int), v_last_day)
      );

      if v_occurrence >= v_rule.starts_on
         and (v_rule.ends_on is null or v_occurrence <= v_rule.ends_on) then
        insert into public.transactions (
          user_id, occurred_on, amount, kind, category_id, subcategory_id,
          reserve_id, description, notes, source, profile_id,
          recurring_rule_id, recurring_occurrence_date
        ) values (
          v_user_id, v_occurrence, v_rule.amount, v_rule.kind,
          v_rule.category_id, v_rule.subcategory_id, v_rule.reserve_id,
          v_rule.name, v_rule.notes, 'manual', v_rule.profile_id,
          v_rule.id, v_occurrence
        )
        on conflict do nothing;
        get diagnostics v_row_count = row_count;
        v_inserted := v_inserted + v_row_count;
      end if;

    elsif v_rule.frequency = 'yearly' then
      if v_rule.month_of_year = target_month then
        v_occurrence := make_date(
          target_year,
          target_month,
          least(coalesce(v_rule.day_of_month, extract(day from v_rule.starts_on)::int), v_last_day)
        );

        if v_occurrence >= v_rule.starts_on
           and (v_rule.ends_on is null or v_occurrence <= v_rule.ends_on) then
          insert into public.transactions (
            user_id, occurred_on, amount, kind, category_id, subcategory_id,
            reserve_id, description, notes, source, profile_id,
            recurring_rule_id, recurring_occurrence_date
          ) values (
            v_user_id, v_occurrence, v_rule.amount, v_rule.kind,
            v_rule.category_id, v_rule.subcategory_id, v_rule.reserve_id,
            v_rule.name, v_rule.notes, 'manual', v_rule.profile_id,
            v_rule.id, v_occurrence
          )
          on conflict do nothing;
          get diagnostics v_row_count = row_count;
          v_inserted := v_inserted + v_row_count;
        end if;
      end if;

    elsif v_rule.frequency in ('weekly', 'biweekly') then
      v_step_days := case when v_rule.frequency = 'weekly' then 7 else 14 end;
      v_occurrence := v_rule.starts_on;

      if v_occurrence < v_month_start then
        v_delta_days := v_month_start - v_occurrence;
        v_occurrence := v_occurrence
          + ((((v_delta_days + v_step_days - 1) / v_step_days)) * v_step_days);
      end if;

      while v_occurrence < v_next_month loop
        exit when v_rule.ends_on is not null and v_occurrence > v_rule.ends_on;

        insert into public.transactions (
          user_id, occurred_on, amount, kind, category_id, subcategory_id,
          reserve_id, description, notes, source, profile_id,
          recurring_rule_id, recurring_occurrence_date
        ) values (
          v_user_id, v_occurrence, v_rule.amount, v_rule.kind,
          v_rule.category_id, v_rule.subcategory_id, v_rule.reserve_id,
          v_rule.name, v_rule.notes, 'manual', v_rule.profile_id,
          v_rule.id, v_occurrence
        )
        on conflict do nothing;
        get diagnostics v_row_count = row_count;
        v_inserted := v_inserted + v_row_count;

        v_occurrence := v_occurrence + v_step_days;
      end loop;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.generate_recurring_transactions(int, int, boolean) from public;

grant execute on function public.generate_recurring_transactions(int, int, boolean) to authenticated;
