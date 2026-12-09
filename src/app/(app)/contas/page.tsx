import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { currentMonth, formatMonthName, monthRange, todayISO } from '@/lib/format';
import { getProfileContext } from '@/lib/profile-context';
import { profileLabel } from '@/lib/profile-selection';
import { buildBillsMonth } from '@/lib/bills-month';
import { Button } from '@/components/ui/button';
import { ContasClient, type BillItem } from './contas-client';

export default async function ContasPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const params = await searchParams;
  const now = currentMonth();
  const requestedYear = Number(params.y);
  const requestedMonth = Number(params.m);
  const year = Number.isInteger(requestedYear) && requestedYear >= 2020 && requestedYear <= 2100 ? requestedYear : now.year;
  const month = Number.isInteger(requestedMonth) && requestedMonth >= 1 && requestedMonth <= 12 ? requestedMonth : now.month;
  const { start, end } = monthRange(year, month);
  const today = todayISO();

  const supabase = await createClient();
  const ctx = await getProfileContext();
  const scope = ctx.active.mode === 'profile'
    ? ctx.activeProfiles.filter((p) => p.id === (ctx.active as { profileId: string }).profileId)
    : ctx.activeProfiles;
  const scopeIds = scope.map((p) => p.id);
  const names = Object.fromEntries(ctx.profiles.map((p) => [p.id, profileLabel(p)]));

  const [billsRes, catsRes] = scopeIds.length
    ? await Promise.all([
        supabase
          .from('recurring_transactions')
          .select('id, profile_id, name, kind, amount, day_of_month, starts_on, active, category_id, subcategory_id')
          .in('profile_id', scopeIds)
          .in('kind', ['despesa', 'receita'])
          .not('day_of_month', 'is', null)
          .order('name')
          .throwOnError(),
        supabase
          .from('categories')
          .select('id, profile_id, name, kind')
          .in('profile_id', scopeIds)
          .eq('archived', false)
          .order('sort_order')
          .throwOnError(),
      ])
    : [{ data: [] }, { data: [] }];

  const bills = (billsRes.data ?? []).map((b) => ({
    ...b,
    amount: Number(b.amount),
    day_of_month: b.day_of_month as number,
  }));
  const ids = bills.map((b) => b.id);
  const { data: paidRows } = ids.length
    ? await supabase
        .from('transactions')
        .select('id, recurring_rule_id, recurring_occurrence_date, amount, occurred_on')
        .in('recurring_rule_id', ids)
        .gte('recurring_occurrence_date', start)
        .lte('recurring_occurrence_date', end)
        .throwOnError()
    : { data: [] };
  const paidTxs = (paidRows ?? []).map((t) => ({
    id: t.id,
    recurring_rule_id: t.recurring_rule_id as string,
    recurring_occurrence_date: t.recurring_occurrence_date as string,
    amount: Number(t.amount),
    occurred_on: t.occurred_on,
  }));

  const { rows, totals } = buildBillsMonth(bills, paidTxs, year, month, today);
  const catName = new Map((catsRes.data ?? []).map((c) => [c.id, c.name]));
  const toItem = (b: (typeof bills)[number]): BillItem => ({
    id: b.id,
    profile_id: b.profile_id,
    profile_name: names[b.profile_id] ?? '',
    name: b.name,
    kind: b.kind as 'despesa' | 'receita',
    amount: b.amount,
    day_of_month: b.day_of_month,
    starts_on: b.starts_on,
    active: b.active,
    category_id: b.category_id,
    category_name: b.category_id ? (catName.get(b.category_id) ?? null) : null,
  });

  const prev = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="eyebrow mb-1">planejamento · {formatMonthName(month, year).toLowerCase()}</p>
          <h1 className="font-display text-4xl tracking-tight">Contas fixas</h1>
          <p className="text-sm text-muted-foreground mt-1">
            O que vence todo mês e o que ainda falta pagar.
          </p>
        </div>
        <div className="flex items-center rounded-md border border-input overflow-hidden self-start">
          <Button variant="ghost" size="sm" asChild className="rounded-none">
            <Link href={`/contas?y=${prev.y}&m=${prev.m}`}>‹</Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="rounded-none">
            <Link href="/contas">hoje</Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="rounded-none">
            <Link href={`/contas?y=${next.y}&m=${next.m}`}>›</Link>
          </Button>
        </div>
      </div>

      <ContasClient
        rows={rows.map((r) => ({
          bill: toItem(r.rule),
          date: r.date,
          status: r.status,
          paid: r.paid ? { amount: r.paid.amount, occurred_on: r.paid.occurred_on } : null,
        }))}
        paused={bills.filter((b) => !b.active).map(toItem)}
        totals={totals}
        profiles={scope.map((p) => ({ id: p.id, label: profileLabel(p) }))}
        categories={(catsRes.data ?? []).map((c) => ({ id: c.id, profile_id: c.profile_id, name: c.name, kind: c.kind }))}
        showProfile={ctx.active.mode === 'consolidated'}
        currentMonthValue={`${now.year}-${String(now.month).padStart(2, '0')}`}
      />
    </div>
  );
}
