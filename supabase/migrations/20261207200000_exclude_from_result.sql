-- Valoria — categorias "fora do resultado" (transferência entre contas próprias, aporte do sócio, etc.).
-- Os lançamentos dessas categorias continuam no saldo, mas não contam como receita/despesa
-- no resumo do mês (painel, relatórios), na distribuição Valoria nem no gráfico por categoria.

alter table public.categories
  add column if not exists exclude_from_result boolean not null default false;

comment on column public.categories.exclude_from_result is
  'Lançamentos desta categoria mexem no saldo, mas ficam fora de receita, despesa e resultado.';

-- 1) Resumo mensal: mesmo contrato; receita/despesa sem as categorias fora do resultado,
--    e o saldo soma essas movimentações à parte (fora_liquido).
create or replace function public.get_monthly_financial_summary(target_year integer, target_month integer, target_profile uuid)
returns table (
  month date, saldo_inicial numeric, total_receita numeric, total_despesa numeric, resultado_operacional numeric,
  total_aportes numeric, disponivel_antes_aportes numeric, saldo_final numeric, transactions_count bigint,
  transf_recebidas numeric, transf_enviadas numeric, entradas_transferidas numeric, pro_labore_pago numeric,
  lucros_distribuidos numeric
)
language sql
stable
set search_path = public
as $$
  with params as (
    select
      make_date(target_year, target_month, 1) as month_start,
      (make_date(target_year, target_month, 1) + interval '1 month')::date as next_month
  ),
  per_profile as (
    select
      coalesce(a.opening_balance, 0)
      + coalesce((
          select sum(
            case t.kind
              when 'receita' then t.amount
              when 'despesa' then -t.amount
              when 'reserva' then -t.amount
              when 'transferencia' then -t.amount
            end
          )
          from public.transactions t
          where t.user_id = auth.uid()
            and t.profile_id = fp.id
            and t.occurred_on < p.month_start
            and (a.anchor_month is null or t.occurred_on >= a.anchor_month)
        ), 0)
      + coalesce((
          select sum(t.amount)
          from public.transactions t
          where t.user_id = auth.uid()
            and t.kind = 'transferencia'
            and t.counterpart_profile_id = fp.id
            and t.occurred_on < p.month_start
            and (a.anchor_month is null or t.occurred_on >= a.anchor_month)
        ), 0) as opening_balance,
      m.receita,
      m.despesa,
      m.fora_liquido,
      m.aportes,
      m.enviadas,
      m.pro_labore,
      m.lucros,
      m.tx_count,
      r.recebidas,
      r.entradas_transferidas,
      r.rx_count
    from public.financial_profiles fp
    cross join params p
    left join lateral (
      select make_date(mb.year, mb.month, 1) as anchor_month, mb.opening_balance
      from public.monthly_balances mb
      where mb.user_id = auth.uid()
        and mb.profile_id = fp.id
        and make_date(mb.year, mb.month, 1) <= p.month_start
      order by mb.year desc, mb.month desc
      limit 1
    ) a on true
    cross join lateral (
      select
        coalesce(sum(t.amount) filter (where t.kind = 'receita' and not coalesce(c.exclude_from_result, false)), 0) as receita,
        coalesce(sum(t.amount) filter (where t.kind = 'despesa' and not coalesce(c.exclude_from_result, false)), 0) as despesa,
        coalesce(sum(case t.kind when 'receita' then t.amount when 'despesa' then -t.amount end)
          filter (where coalesce(c.exclude_from_result, false)), 0) as fora_liquido,
        coalesce(sum(t.amount) filter (where t.kind = 'reserva'), 0) as aportes,
        coalesce(sum(t.amount) filter (where t.kind = 'transferencia'), 0) as enviadas,
        coalesce(sum(t.amount) filter (where t.kind = 'transferencia' and t.transfer_reason = 'pro_labore'), 0) as pro_labore,
        coalesce(sum(t.amount) filter (where t.kind = 'transferencia' and t.transfer_reason = 'lucros'), 0) as lucros,
        count(t.id) as tx_count
      from public.transactions t
      left join public.categories c on c.id = t.category_id
      where t.user_id = auth.uid()
        and t.profile_id = fp.id
        and t.occurred_on >= p.month_start
        and t.occurred_on < p.next_month
    ) m
    cross join lateral (
      select
        coalesce(sum(t.amount), 0) as recebidas,
        coalesce(sum(t.amount) filter (where t.transfer_reason in ('pro_labore', 'lucros', 'outro')), 0) as entradas_transferidas,
        count(t.id) as rx_count
      from public.transactions t
      where t.user_id = auth.uid()
        and t.kind = 'transferencia'
        and t.counterpart_profile_id = fp.id
        and t.occurred_on >= p.month_start
        and t.occurred_on < p.next_month
    ) r
    where fp.user_id = auth.uid()
      and (target_profile is null or fp.id = target_profile)
  ),
  totals as (
    select
      coalesce(sum(opening_balance), 0) as opening_balance,
      coalesce(sum(receita), 0) as receita,
      coalesce(sum(despesa), 0) as despesa,
      coalesce(sum(fora_liquido), 0) as fora_liquido,
      coalesce(sum(aportes), 0) as aportes,
      coalesce(sum(enviadas), 0) as enviadas,
      coalesce(sum(pro_labore), 0) as pro_labore,
      coalesce(sum(lucros), 0) as lucros,
      coalesce(sum(tx_count), 0)::bigint as tx_count,
      coalesce(sum(recebidas), 0) as recebidas,
      coalesce(sum(entradas_transferidas), 0) as entradas_transferidas,
      coalesce(sum(rx_count), 0)::bigint as rx_count
    from per_profile
  )
  select
    p.month_start,
    o.opening_balance,
    o.receita,
    o.despesa,
    case
      when target_profile is null then o.receita - o.despesa
      else o.receita + o.entradas_transferidas - o.despesa - o.pro_labore
    end,
    o.aportes,
    o.opening_balance + o.receita - o.despesa + o.fora_liquido + o.recebidas - o.enviadas,
    o.opening_balance + o.receita - o.despesa + o.fora_liquido + o.recebidas - o.enviadas - o.aportes,
    case when target_profile is null then o.tx_count else o.tx_count + o.rx_count end,
    case when target_profile is null then 0 else o.recebidas end,
    case when target_profile is null then 0 else o.enviadas end,
    case when target_profile is null then 0 else o.entradas_transferidas end,
    case when target_profile is null then 0 else o.pro_labore end,
    case when target_profile is null then 0 else o.lucros end
  from params p
  cross join totals o;
$$;

-- 2) Distribuição Valoria: despesas fora do resultado não entram nos grupos.
create or replace view public.nce_distribution with (security_invoker = true) as
select t.user_id,
  date_trunc('month', t.occurred_on::timestamptz)::date as month,
  coalesce(s.group_override, c."group",
    case when t.kind = 'reserva' then 'construcao'::category_group else null::category_group end) as group_name,
  sum(t.amount) as total,
  count(*) as transactions_count,
  t.profile_id
from public.transactions t
left join public.categories c on c.id = t.category_id
left join public.subcategories s on s.id = t.subcategory_id
where (t.kind = 'despesa' or t.kind = 'reserva')
  and not coalesce(c.exclude_from_result, false)
group by t.user_id, t.profile_id, date_trunc('month', t.occurred_on::timestamptz),
  coalesce(s.group_override, c."group",
    case when t.kind = 'reserva' then 'construcao'::category_group else null::category_group end);

-- 3) Gráfico por categoria: expõe a marcação (coluna nova no fim) para o painel filtrar.
create or replace view public.category_breakdown with (security_invoker = true) as
select t.user_id,
  date_trunc('month', t.occurred_on::timestamptz)::date as month,
  c.id as category_id,
  c.name as category_name,
  c.color as category_color,
  t.kind,
  sum(t.amount) as total,
  count(*) as transactions_count,
  t.profile_id,
  coalesce(c.exclude_from_result, false) as exclude_from_result
from public.transactions t
left join public.categories c on c.id = t.category_id
group by t.user_id, t.profile_id, date_trunc('month', t.occurred_on::timestamptz), c.id, c.name, c.color, t.kind;
