-- Alimentar fácil: regras de categoria e vínculo lançamento <-> conta prevista.
-- SEMPRE dentro de begin; <migration> <este arquivo> rollback;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('ffffffff-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-a@example.invalid', '{"full_name":"A"}'),
  ('ffffffff-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-b@example.invalid', '{"full_name":"B"}');
insert into public.financial_profiles (user_id, kind, name)
  values ('ffffffff-0000-0000-0000-00000000000a', 'pj', 'Oficina A');

create temp table fx as
select
  'ffffffff-0000-0000-0000-00000000000a'::uuid as ua,
  'ffffffff-0000-0000-0000-00000000000b'::uuid as ub,
  public.pf_profile_id('ffffffff-0000-0000-0000-00000000000a') as pf,
  (select id from public.financial_profiles where user_id = 'ffffffff-0000-0000-0000-00000000000a' and kind = 'pj') as pj,
  gen_random_uuid() as cat_pf, gen_random_uuid() as cat_pj, gen_random_uuid() as cat_pj2,
  gen_random_uuid() as sub_pj2, gen_random_uuid() as bill_pf, gen_random_uuid() as bill_pj;

-- Fixtures próprias: categorias (PF e PJ) e contas previstas de A.
do $$ declare r record; begin
  select * into r from fx;
  insert into public.categories (id, user_id, profile_id, name, kind) values
    (r.cat_pf, r.ua, r.pf, 'af cat pf', 'despesa'),
    (r.cat_pj, r.ua, r.pj, 'af cat pj', 'despesa'),
    (r.cat_pj2, r.ua, r.pj, 'af cat pj 2', 'despesa');
  insert into public.subcategories (id, category_id, user_id, name) values (r.sub_pj2, r.cat_pj2, r.ua, 'af sub');
  insert into public.recurring_transactions (id, user_id, profile_id, name, kind, amount, frequency, day_of_month, starts_on) values
    (r.bill_pf, r.ua, r.pf, 'Conta PF', 'despesa', 100, 'monthly', 5, '2026-01-01'),
    (r.bill_pj, r.ua, r.pj, 'Conta PJ', 'despesa', 100, 'monthly', 5, '2026-01-01');
  if (select auto_generate from public.recurring_transactions where id = r.bill_pj) then
    raise exception 'ta_00: auto_generate deveria nascer false';
  end if;
  insert into public.category_rules (user_id, profile_id, pattern, category_id)
    values (r.ua, r.pj, 'posto', r.cat_pj);
end $$;

-- ta_01_rls: B não vê a regra de A
do $$ declare r record; v_n int; begin
  select * into r from fx;
  perform set_config('request.jwt.claims',
    json_build_object('sub', r.ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.category_rules;
  execute 'reset role';
  if v_n <> 0 then raise exception 'ta_01: B enxerga regra de A (%)', v_n; end if;
end $$;

-- ta_02_categoria_de_outro_perfil
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.category_rules (user_id, profile_id, pattern, category_id)
      values (r.ua, r.pj, 'uber', r.cat_pf);
    raise exception 'ta_02: aceitou categoria da PF numa regra da PJ';
  exception when sqlstate '23514' then null; end;
end $$;

-- ta_03_subcategoria_de_outra_categoria
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.category_rules (user_id, profile_id, pattern, category_id, subcategory_id)
      values (r.ua, r.pj, 'uber', r.cat_pj, r.sub_pj2);
    raise exception 'ta_03: aceitou subcategoria de outra categoria';
  exception when sqlstate '23514' then null; end;
end $$;

-- ta_04_padrao_repetido_e_curto
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.category_rules (user_id, profile_id, pattern, category_id)
      values (r.ua, r.pj, 'posto', r.cat_pj);
    raise exception 'ta_04: aceitou o mesmo padrão duas vezes';
  exception when unique_violation then null; end;
  begin
    insert into public.category_rules (user_id, profile_id, pattern, category_id)
      values (r.ua, r.pj, 'a', r.cat_pj);
    raise exception 'ta_04b: aceitou padrão de 1 letra';
  exception when check_violation then null; end;
end $$;

-- ta_05_perfil_diferente
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
      values (r.ua, r.pj, '2026-03-05', 100, 'despesa', 'x', r.bill_pf, '2026-03-05');
    raise exception 'ta_05: ligou lançamento da PJ a conta da PF';
  exception when sqlstate '23514' then null; end;
end $$;

-- ta_06_tipo_diferente
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
      values (r.ua, r.pj, '2026-03-05', 100, 'receita', 'x', r.bill_pj, '2026-03-05');
    raise exception 'ta_06: ligou receita a conta de despesa';
  exception when sqlstate '23514' then null; end;
end $$;

-- ta_07_mais_de_31_dias
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
      values (r.ua, r.pj, '2026-02-15', 100, 'despesa', 'x', r.bill_pj, '2026-01-05');
    raise exception 'ta_07: aceitou 41 dias de distância';
  exception when sqlstate '23514' then null; end;
end $$;

-- ta_08_uma_ocorrencia_por_mes
do $$ declare r record; begin
  select * into r from fx;
  insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
    values (r.ua, r.pj, '2026-03-05', 100, 'despesa', 'x', r.bill_pj, '2026-03-05');
  begin
    insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
      values (r.ua, r.pj, '2026-03-10', 100, 'despesa', 'y', r.bill_pj, '2026-03-10');
    raise exception 'ta_08: duas ocorrências no mesmo mês';
  exception when unique_violation then null; end;
end $$;

-- ta_09_data_diferente_do_vencimento + ta_10_apagar_conta_solta_lancamento
do $$ declare r record; v_tx uuid; v_row record; begin
  select * into r from fx;
  insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, recurring_rule_id, recurring_occurrence_date)
    values (r.ua, r.pj, '2026-04-08', 100, 'despesa', 'z', r.bill_pj, '2026-04-05')
    returning id into v_tx;
  select * into v_row from public.transactions where id = v_tx;
  if v_row.recurring_occurrence_date <> '2026-04-05' then raise exception 'ta_09: ocorrência mudou'; end if;

  delete from public.recurring_transactions where id = r.bill_pj;
  select * into v_row from public.transactions where id = v_tx;
  if v_row.id is null then raise exception 'ta_10: lançamento sumiu'; end if;
  if v_row.recurring_rule_id is not null or v_row.recurring_occurrence_date is not null then
    raise exception 'ta_10: lançamento continuou ligado';
  end if;
end $$;

-- ta_11_apagar_usuario_com_regra_subcategoria_e_lancamento_ligado (cascata não trava)
do $$ declare r record; v_cat uuid := gen_random_uuid(); v_sub uuid := gen_random_uuid(); begin
  select * into r from fx;
  insert into public.categories (id, user_id, profile_id, name, kind) values (v_cat, r.ua, r.pj, 'af cat del', 'despesa');
  insert into public.subcategories (id, category_id, user_id, name) values (v_sub, v_cat, r.ua, 'af sub del');
  insert into public.category_rules (user_id, profile_id, pattern, category_id, subcategory_id)
    values (r.ua, r.pj, 'cascata', v_cat, v_sub);
  insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, category_id, subcategory_id)
    values (r.ua, r.pj, '2026-05-05', 100, 'despesa', 'w', v_cat, v_sub);
  delete from auth.users where id = r.ua;
  if exists (select 1 from public.category_rules where user_id = r.ua) then
    raise exception 'ta_11: regra sobrou depois de apagar o usuário';
  end if;
end $$;

select 'ALL PASSED' as result;
