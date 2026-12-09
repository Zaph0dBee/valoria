-- Recomendações: tabela spending_actions (RLS, dono do perfil, unique, set null).
-- SEMPRE dentro de begin; <migration> <este arquivo> rollback;  (como supabase_admin)

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('eeeeeeee-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa-a@example.invalid', '{"full_name":"A"}'),
  ('eeeeeeee-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa-b@example.invalid', '{"full_name":"B"}');
insert into public.financial_profiles (user_id, kind, name)
  values ('eeeeeeee-0000-0000-0000-00000000000a', 'pj', 'Loja A');

create temp table fx as
select
  'eeeeeeee-0000-0000-0000-00000000000a'::uuid as ua,
  'eeeeeeee-0000-0000-0000-00000000000b'::uuid as ub,
  public.pf_profile_id('eeeeeeee-0000-0000-0000-00000000000a') as pf,
  (select id from public.financial_profiles where user_id = 'eeeeeeee-0000-0000-0000-00000000000a' and kind = 'pj') as pj,
  gen_random_uuid() as cat_pf;

do $$ declare r record; begin
  select * into r from fx;
  insert into public.categories (id, user_id, profile_id, name, kind)
    values (r.cat_pf, r.ua, r.pf, 'sa lazer', 'despesa');
end $$;

-- sa_01_dono_insere: A grava a própria decisão
do $$ declare r record; v_n int; begin
  select * into r from fx;
  perform set_config('request.jwt.claims', json_build_object('sub', r.ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, category_id, label, status, baseline_monthly)
    values (r.ua, r.pf, 'diminuir', 'categoria', r.cat_pf::text, 'diminuir', r.cat_pf, 'sa lazer', 'feito', 320.50);
  insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
    values (r.ua, r.pf, 'substituir', 'estabelecimento', 'app-transporte:uber', 'app-transporte', 'Uber', 'mantenho');
  select count(*) into v_n from public.spending_actions;
  execute 'reset role';
  if v_n <> 2 then raise exception 'sa_01: A deveria ver 2 decisões (%)', v_n; end if;
end $$;

-- sa_02_outro_usuario: B não vê nem grava em nome de A
do $$ declare r record; v_n int; begin
  select * into r from fx;
  perform set_config('request.jwt.claims', json_build_object('sub', r.ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.spending_actions;
  if v_n <> 0 then raise exception 'sa_02: B enxerga decisões de A (%)', v_n; end if;
  begin
    insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
      values (r.ua, r.pf, 'cortar', 'estabelecimento', 'streaming:netflix', 'streaming', 'Netflix', 'feito');
    raise exception 'sa_02b: B gravou decisão com user_id de A';
  exception when insufficient_privilege or check_violation then null; end;
  execute 'reset role';
end $$;

-- sa_03_perfil_de_outro_usuario: B com o próprio user_id no perfil de A é recusado
do $$ declare r record; begin
  select * into r from fx;
  perform set_config('request.jwt.claims', json_build_object('sub', r.ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
      values (r.ub, r.pf, 'cortar', 'estabelecimento', 'streaming:netflix', 'streaming', 'Netflix', 'feito');
    raise exception 'sa_03: aceitou o perfil de outro usuário';
  exception when sqlstate '23514' then null; end;
  execute 'reset role';
end $$;

-- sa_04_unique_e_checks: mesma (perfil, ação, tipo, chave) não duplica; enums travados
do $$ declare r record; begin
  select * into r from fx;
  begin
    insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
      values (r.ua, r.pf, 'substituir', 'estabelecimento', 'app-transporte:uber', 'app-transporte', 'Uber', 'feito');
    raise exception 'sa_04: aceitou decisão duplicada';
  exception when unique_violation then null; end;
  begin
    insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
      values (r.ua, r.pf, 'apagar', 'estabelecimento', 'x:y', 'x', 'X', 'feito');
    raise exception 'sa_04b: aceitou ação fora da lista';
  exception when check_violation then null; end;
  -- mesma chave no outro perfil (PJ) é outra decisão
  insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
    values (r.ua, r.pj, 'substituir', 'estabelecimento', 'app-transporte:uber', 'app-transporte', 'Uber', 'feito');
end $$;

-- sa_05_perfil_arquivado: não grava decisão nova em perfil arquivado
do $$ declare r record; begin
  select * into r from fx;
  update public.financial_profiles set archived = true where id = r.pj;
  begin
    insert into public.spending_actions (user_id, profile_id, action, target_type, target_key, rule_id, label, status)
      values (r.ua, r.pj, 'cortar', 'estabelecimento', 'streaming:netflix', 'streaming', 'Netflix', 'feito');
    raise exception 'sa_05: aceitou perfil arquivado';
  exception when sqlstate '23514' then null; end;
  update public.financial_profiles set archived = false where id = r.pj;
end $$;

-- sa_06_apagar_categoria: category_id vira null e a decisão fica
do $$ declare r record; v_cat uuid; v_n int; begin
  select * into r from fx;
  delete from public.categories where id = r.cat_pf;
  select count(*), max(category_id::text)::uuid into v_n, v_cat
    from public.spending_actions where profile_id = r.pf and action = 'diminuir';
  if v_n <> 1 then raise exception 'sa_06: decisão sumiu ao apagar a categoria'; end if;
  if v_cat is not null then raise exception 'sa_06b: category_id não virou null'; end if;
end $$;

-- sa_07_excluir_empresa: delete_company (como A) leva as decisões da empresa pela cascata
do $$ declare r record; v_n int; begin
  select * into r from fx;
  perform set_config('request.jwt.claims', json_build_object('sub', r.ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.delete_company(r.pj);
  execute 'reset role';
  select count(*) into v_n from public.spending_actions where profile_id = r.pj;
  if v_n <> 0 then raise exception 'sa_07: decisões da empresa ficaram órfãs (%)', v_n; end if;
end $$;
