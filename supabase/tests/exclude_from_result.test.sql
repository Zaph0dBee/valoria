-- Categorias "fora do resultado": saem de receita/despesa/NCE, mas o saldo continua certo.
-- SEMPRE dentro de begin; <migration> <este arquivo> rollback;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('ffffffff-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'efr@example.invalid', '{"full_name":"E"}');

do $$
declare
  u uuid := 'ffffffff-0000-0000-0000-0000000000e1';
  pf uuid := public.pf_profile_id('ffffffff-0000-0000-0000-0000000000e1');
  c_rec uuid := gen_random_uuid(); c_rec_fora uuid := gen_random_uuid();
  c_desp uuid := gen_random_uuid(); c_desp_fora uuid := gen_random_uuid();
  s record; nce numeric; br boolean;
begin
  insert into public.categories (id, user_id, profile_id, name, kind, "group", exclude_from_result) values
    (c_rec, u, pf, 'efr receita', 'receita', null, false),
    (c_rec_fora, u, pf, 'efr vinda da outra conta', 'receita', null, true),
    (c_desp, u, pf, 'efr mercado', 'despesa', 'necessidades', false),
    (c_desp_fora, u, pf, 'efr ida para a outra conta', 'despesa', 'necessidades', true);
  insert into public.transactions (user_id, profile_id, occurred_on, amount, kind, description, category_id) values
    (u, pf, '2026-05-10', 1000, 'receita', 'r', c_rec),
    (u, pf, '2026-05-11', 500, 'receita', 'rf', c_rec_fora),
    (u, pf, '2026-05-12', 300, 'despesa', 'd', c_desp),
    (u, pf, '2026-05-13', 200, 'despesa', 'df', c_desp_fora),
    (u, pf, '2026-05-14', 50, 'despesa', 'sem categoria', null);

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select * into s from public.get_monthly_financial_summary(2026, 5, pf);
  if s.total_receita <> 1000 then raise exception 'efr_1: receita % (esperado 1000)', s.total_receita; end if;
  if s.total_despesa <> 350 then raise exception 'efr_2: despesa % (esperado 350)', s.total_despesa; end if;
  if s.resultado_operacional <> 650 then raise exception 'efr_3: resultado %', s.resultado_operacional; end if;
  -- saldo = 1000 + 500 - 300 - 200 - 50
  if s.saldo_final <> 950 then raise exception 'efr_4: saldo final % (esperado 950)', s.saldo_final; end if;

  select * into s from public.get_monthly_financial_summary(2026, 6, pf);
  if s.saldo_inicial <> 950 then raise exception 'efr_5: saldo inicial do mês seguinte % (esperado 950)', s.saldo_inicial; end if;

  select * into s from public.get_monthly_financial_summary(2026, 5, null);
  if s.total_receita <> 1000 or s.saldo_final <> 950 then raise exception 'efr_6: consolidado errado'; end if;

  select sum(total) into nce from public.nce_distribution where profile_id = pf and month = '2026-05-01';
  if nce <> 350 then raise exception 'efr_7: NCE soma % (esperado 350)', nce; end if;

  select exclude_from_result into br from public.category_breakdown where category_id = c_desp_fora;
  if br is not true then raise exception 'efr_8: category_breakdown não marca a categoria fora do resultado'; end if;

  reset role;
end $$;

select 'ALL PASSED' as result;
