-- Categorias padrão para TODAS as contas, com os itens novos da planilha modelo.
--
-- Antes o modelo só era criado se a pessoa marcasse a opção no cadastro (e,
-- com confirmação de e-mail, dependia de um parâmetro no link). Agora o
-- próprio cadastro (handle_new_user) aplica o modelo.
--
-- Contas existentes:
--   * nunca receberam o modelo (onboarded_at nulo) → recebem o modelo inteiro;
--   * já tinham → recebem só os itens novos, sem recriar o que a pessoa apagou
--     (subcategoria nova só entra se o grupo dela ainda existir).

-- 1) Modelo com os itens novos ------------------------------------------------
create or replace function public.apply_financial_template(target_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cat_id uuid;
  v_pf uuid := public.ensure_pf_profile(target_user);
begin
  if v_pf is null then
    raise exception 'Perfil pessoal não encontrado' using errcode = '23514';
  end if;

  -- Normaliza alguns nomes do template antigo sem quebrar referências.
  update public.categories c
  set name = 'Rendimento de Juros', sort_order = 2
  where c.user_id = target_user and c.profile_id = v_pf and c.kind = 'receita' and c.name = 'Rendimento'
    and not exists (
      select 1 from public.categories x
      where x.user_id = target_user and x.profile_id = v_pf and x.kind = 'receita' and x.name = 'Rendimento de Juros'
    );

  update public.categories c
  set name = 'Diversos', sort_order = 7
  where c.user_id = target_user and c.profile_id = v_pf and c.kind = 'receita' and c.name = 'Outros'
    and not exists (
      select 1 from public.categories x
      where x.user_id = target_user and x.profile_id = v_pf and x.kind = 'receita' and x.name = 'Diversos'
    );

  update public.categories c
  set name = 'Outros Objetivos', sort_order = 6, "group" = 'construcao'
  where c.user_id = target_user and c.profile_id = v_pf and c.kind = 'reserva' and c.name = 'Objetivos'
    and not exists (
      select 1 from public.categories x
      where x.user_id = target_user and x.profile_id = v_pf and x.kind = 'reserva' and x.name = 'Outros Objetivos'
    );

  -- Receitas da planilha.
  insert into public.categories (user_id, profile_id, name, kind, color, sort_order) values
    (target_user, v_pf, 'Salário',              'receita', '#B99154', 1),
    (target_user, v_pf, 'Rendimento de Juros',  'receita', '#B99154', 2),
    (target_user, v_pf, 'Dividendos',            'receita', '#B99154', 3),
    (target_user, v_pf, 'Reembolsos',            'receita', '#B99154', 4),
    (target_user, v_pf, 'Renda Extra',           'receita', '#B99154', 5),
    (target_user, v_pf, 'Pensão',                'receita', '#B99154', 6),
    (target_user, v_pf, 'Diversos',              'receita', '#B99154', 7),
    (target_user, v_pf, 'Vendas',                'receita', '#B99154', 8)
  on conflict (profile_id, name, kind) do update
    set sort_order = excluded.sort_order;

  -- Construção / aportes.
  insert into public.categories (user_id, profile_id, name, kind, color, sort_order, "group") values
    (target_user, v_pf, 'Reserva de Emergência',    'reserva', '#0A2E20', 1, 'construcao'),
    (target_user, v_pf, 'Independência Financeira', 'reserva', '#0A2E20', 2, 'construcao'),
    (target_user, v_pf, 'Investimentos',             'reserva', '#0A2E20', 3, 'construcao'),
    (target_user, v_pf, 'Reforma da Casa',           'reserva', '#0A2E20', 4, 'construcao'),
    (target_user, v_pf, 'Quitação de Dívidas',       'reserva', '#0A2E20', 5, 'construcao'),
    (target_user, v_pf, 'Outros Objetivos',          'reserva', '#0A2E20', 6, 'construcao')
  on conflict (profile_id, name, kind) do update
    set sort_order = excluded.sort_order,
        "group" = excluded."group";

  -- Grandes grupos de despesas.
  insert into public.categories (user_id, profile_id, name, kind, color, sort_order, "group") values
    (target_user, v_pf, 'Casa',               'despesa', '#0A2E20', 1,  'necessidades'),
    (target_user, v_pf, 'Transporte',         'despesa', '#0A2E20', 2,  'necessidades'),
    (target_user, v_pf, 'Alimentação',        'despesa', '#0A2E20', 3,  'necessidades'),
    (target_user, v_pf, 'Crianças',           'despesa', '#9FA88A', 4,  'necessidades'),
    (target_user, v_pf, 'Saúde',              'despesa', '#9FA88A', 5,  'necessidades'),
    (target_user, v_pf, 'Lazer',              'despesa', '#B99154', 6,  'estilo'),
    (target_user, v_pf, 'Gastos Pessoais',    'despesa', '#B99154', 7,  'estilo'),
    (target_user, v_pf, 'Férias/Viagens',     'despesa', '#B99154', 8,  'estilo'),
    (target_user, v_pf, 'Pet',                'despesa', '#B99154', 9,  'livre'),
    (target_user, v_pf, 'Custos Financeiros', 'despesa', '#78716c', 10, 'livre')
  on conflict (profile_id, name, kind) do update
    set sort_order = excluded.sort_order,
        "group" = excluded."group";

  -- Casa
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Casa' and kind = 'despesa';

  update public.subcategories s set name = 'Energia elétrica'
  where s.category_id = cat_id and s.name = 'Energia'
    and not exists (select 1 from public.subcategories x where x.category_id = cat_id and x.name = 'Energia elétrica');

  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Aluguel/Financiamento', 1),
    (cat_id, target_user, 'Seguro residencial', 2),
    (cat_id, target_user, 'Energia elétrica', 3),
    (cat_id, target_user, 'Água', 4),
    (cat_id, target_user, 'Telefone', 5),
    (cat_id, target_user, 'TV', 6),
    (cat_id, target_user, 'Internet', 7),
    (cat_id, target_user, 'Taxa de lixo', 8),
    (cat_id, target_user, 'Condomínio', 9),
    (cat_id, target_user, 'Utensílios', 10),
    (cat_id, target_user, 'Melhorias', 11),
    (cat_id, target_user, 'Outros', 12),
    (cat_id, target_user, 'Faxina/Diarista', 13),
    (cat_id, target_user, 'Segurança', 14),
    (cat_id, target_user, 'Serviços/Reparos', 15)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Transporte
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Transporte' and kind = 'despesa';

  update public.subcategories s set name = 'Reparos/Manutenção'
  where s.category_id = cat_id and s.name = 'Manutenção'
    and not exists (select 1 from public.subcategories x where x.category_id = cat_id and x.name = 'Reparos/Manutenção');
  update public.subcategories s set name = 'Seguro Automóvel'
  where s.category_id = cat_id and s.name = 'Seguro'
    and not exists (select 1 from public.subcategories x where x.category_id = cat_id and x.name = 'Seguro Automóvel');

  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Parcelas do Carro', 1),
    (cat_id, target_user, 'Seguro Automóvel', 2),
    (cat_id, target_user, 'Combustível', 3),
    (cat_id, target_user, 'Transporte Público', 4),
    (cat_id, target_user, 'Pedágio', 5),
    (cat_id, target_user, 'Estacionamento', 6),
    (cat_id, target_user, 'Reparos/Manutenção', 7),
    (cat_id, target_user, 'IPVA', 8),
    (cat_id, target_user, 'Taxa de Habilitação', 9),
    (cat_id, target_user, 'Aplicativos (Uber/99)', 10),
    (cat_id, target_user, 'Lavagem', 11)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Alimentação
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Alimentação' and kind = 'despesa';

  update public.subcategories s set name = 'Pedidos APP/Delivery'
  where s.category_id = cat_id and s.name = 'Delivery'
    and not exists (select 1 from public.subcategories x where x.category_id = cat_id and x.name = 'Pedidos APP/Delivery');

  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Supermercado', 1),
    (cat_id, target_user, 'Padaria', 2),
    (cat_id, target_user, 'Pedidos APP/Delivery', 3),
    (cat_id, target_user, 'Restaurantes', 4),
    (cat_id, target_user, 'Feira', 5),
    (cat_id, target_user, 'Outros', 6)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Crianças
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Crianças' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Mensalidade Escolar', 1),
    (cat_id, target_user, 'Material Escolar', 2),
    (cat_id, target_user, 'Esportes', 3),
    (cat_id, target_user, 'Idiomas', 4),
    (cat_id, target_user, 'Lanches', 5),
    (cat_id, target_user, 'Festas', 6),
    (cat_id, target_user, 'Presentes', 7),
    (cat_id, target_user, 'Outros', 8),
    (cat_id, target_user, 'Terapia', 9)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Lazer
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Lazer' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Cinema/Streaming', 1),
    (cat_id, target_user, 'Shows', 2),
    (cat_id, target_user, 'Esportes', 3),
    (cat_id, target_user, 'Outras Atividades', 4),
    (cat_id, target_user, 'Aplicativos', 5)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Saúde
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Saúde' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Plano de Saúde', 1),
    (cat_id, target_user, 'Academia', 2),
    (cat_id, target_user, 'Médico/Dentista', 3),
    (cat_id, target_user, 'Remédios', 4),
    (cat_id, target_user, 'Consultas Particulares', 5),
    (cat_id, target_user, 'Seguro de Vida', 6),
    (cat_id, target_user, 'Exames', 7)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Gastos pessoais
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Gastos Pessoais' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Roupas', 1),
    (cat_id, target_user, 'Sapatos', 2),
    (cat_id, target_user, 'Acessórios', 3),
    (cat_id, target_user, 'Estética', 4),
    (cat_id, target_user, 'Farmácia', 5),
    (cat_id, target_user, 'Educação', 6),
    (cat_id, target_user, 'Presentes', 7),
    (cat_id, target_user, 'Doação', 8),
    (cat_id, target_user, 'Livros', 9),
    (cat_id, target_user, 'Celular', 10),
    (cat_id, target_user, 'Joias', 11),
    (cat_id, target_user, 'Compras online', 12),
    (cat_id, target_user, 'Dízimo/Oferta', 13)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Férias / viagens
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Férias/Viagens' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Passagens', 1),
    (cat_id, target_user, 'Acomodações', 2),
    (cat_id, target_user, 'Alimentação', 3),
    (cat_id, target_user, 'Lembrancinhas', 4),
    (cat_id, target_user, 'Animais/Pet', 5),
    (cat_id, target_user, 'Aluguel de Carro', 6)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Pet
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Pet' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Veterinário', 1),
    (cat_id, target_user, 'Remédios', 2),
    (cat_id, target_user, 'Banho e Tosa', 3),
    (cat_id, target_user, 'Hospedagens', 4),
    (cat_id, target_user, 'Outros', 5),
    (cat_id, target_user, 'Ração', 6)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;

  -- Custos financeiros
  select id into cat_id from public.categories
  where user_id = target_user and profile_id = v_pf and name = 'Custos Financeiros' and kind = 'despesa';
  insert into public.subcategories (category_id, user_id, name, sort_order) values
    (cat_id, target_user, 'Tarifas de Cartão', 1),
    (cat_id, target_user, 'Juros', 2),
    (cat_id, target_user, 'Multas por atraso', 3),
    (cat_id, target_user, 'Parcelas de Empréstimos', 4),
    (cat_id, target_user, 'Outros', 5),
    (cat_id, target_user, 'Consórcios', 6),
    (cat_id, target_user, 'Impostos', 7),
    (cat_id, target_user, 'Acordos judiciais', 8)
  on conflict (category_id, name) do update set sort_order = excluded.sort_order;
end;
$$;

-- 2) Cadastro aplica o modelo -------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, onboarded_at)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), now());

  insert into public.financial_profiles (user_id, kind, name)
  values (
    new.id,
    'pf',
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'Você'
    )
  )
  on conflict (user_id) where kind = 'pf' do nothing;

  perform public.apply_financial_template(new.id);

  return new;
end;
$$;

-- 3) Contas que nunca receberam o modelo: modelo inteiro ----------------------
do $$
declare
  r record;
begin
  for r in select id from public.profiles where onboarded_at is null loop
    perform public.apply_financial_template(r.id);
    update public.profiles set onboarded_at = now() where id = r.id;
  end loop;
end;
$$;

-- 4) Contas que já tinham: só os itens novos ----------------------------------
insert into public.categories (user_id, profile_id, name, kind, color, sort_order)
select fp.user_id, fp.id, 'Vendas', 'receita', '#B99154', 8
from public.financial_profiles fp
where fp.kind = 'pf'
on conflict (profile_id, name, kind) do nothing;

insert into public.subcategories (category_id, user_id, name, sort_order)
select c.id, c.user_id, n.sub, n.ord
from (values
  ('Casa', 'Faxina/Diarista', 13),
  ('Casa', 'Segurança', 14),
  ('Casa', 'Serviços/Reparos', 15),
  ('Transporte', 'Aplicativos (Uber/99)', 10),
  ('Transporte', 'Lavagem', 11),
  ('Crianças', 'Terapia', 9),
  ('Gastos Pessoais', 'Joias', 11),
  ('Gastos Pessoais', 'Compras online', 12),
  ('Gastos Pessoais', 'Dízimo/Oferta', 13),
  ('Pet', 'Ração', 6),
  ('Custos Financeiros', 'Consórcios', 6),
  ('Custos Financeiros', 'Impostos', 7),
  ('Custos Financeiros', 'Acordos judiciais', 8)
) as n(cat, sub, ord)
join public.categories c on c.name = n.cat and c.kind = 'despesa' and not c.archived
join public.financial_profiles fp on fp.id = c.profile_id and fp.kind = 'pf'
on conflict (category_id, name) do nothing;
