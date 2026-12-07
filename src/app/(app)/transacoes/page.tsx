import { createClient } from '@/lib/supabase/server';
import { TransactionsClient, type InitialBill } from './transactions-client';
import type { TransactionKind } from '@/types/database';
import { getProfileContext } from '@/lib/profile-context';
import { defaultPaidDate, occurrenceDate } from '@/lib/planned-bills';
import { todayISO } from '@/lib/format';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_KINDS = new Set<TransactionKind>(['receita', 'despesa', 'reserva']);

export default async function TransacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; kind?: string; reserve?: string; bill?: string; occ?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  // ?bill=<conta>&occ=<vencimento>: abre o formulário preenchido para pagar a conta prevista.
  let initialBill: InitialBill | undefined;
  if (params.bill && params.occ && UUID_RE.test(params.bill) && /^\d{4}-\d{2}-\d{2}$/.test(params.occ)) {
    const { data: bill } = await supabase
      .from('recurring_transactions')
      .select('id, name, kind, amount, day_of_month, starts_on, category_id, subcategory_id, profile_id')
      .eq('id', params.bill)
      .eq('active', true)
      .maybeSingle();
    if (
      bill?.day_of_month &&
      bill.kind !== 'transferencia' &&
      occurrenceDate(
        { day_of_month: bill.day_of_month, starts_on: bill.starts_on },
        Number(params.occ.slice(0, 4)),
        Number(params.occ.slice(5, 7)),
      ) === params.occ
    ) {
      initialBill = {
        rule_id: bill.id,
        name: bill.name,
        occurrence_date: params.occ,
        amount: Number(bill.amount),
        kind: bill.kind,
        category_id: bill.category_id,
        subcategory_id: bill.subcategory_id,
        profile_id: bill.profile_id,
        paid_on: defaultPaidDate(params.occ, todayISO()),
      };
    }
  }

  const profileCtx = await getProfileContext();
  const profileId = profileCtx.active.mode === 'profile' ? profileCtx.active.profileId : null;

  let txQuery = supabase
    .from('transactions')
    .select('id, profile_id, counterpart_profile_id, transfer_reason, occurred_on, amount, kind, description, notes, category_id, subcategory_id, reserve_id, recurring_rule_id, recurring_occurrence_date, recurring_transactions(name), categories(name, color), reserves(name), financial_profiles!transactions_profile_id_fkey(name, color, kind)')
    .order('occurred_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);
  // A visão de um perfil inclui as transferências que ele RECEBE.
  if (profileId) txQuery = txQuery.or(`profile_id.eq.${profileId},counterpart_profile_id.eq.${profileId}`);

  const [txRes, catRes, subRes, reserveRes] = await Promise.all([
    txQuery,
    supabase.from('categories').select('id, profile_id, name, kind, color').eq('archived', false).order('sort_order'),
    supabase.from('subcategories').select('id, category_id, name').eq('archived', false).order('sort_order'),
    supabase.from('reserves').select('id, name').eq('archived', false).order('created_at'),
  ]);

  const initialKind = VALID_KINDS.has(params.kind as TransactionKind)
    ? (params.kind as TransactionKind)
    : undefined;

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-1">movimentação</p>
        <h1 className="font-display text-4xl tracking-tight">Lançamentos</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Receitas, despesas e aportes em um só lugar. Aportes podem atualizar suas metas automaticamente.
        </p>
      </div>

      <TransactionsClient
        initialTransactions={txRes.data ?? []}
        categories={catRes.data ?? []}
        subcategories={subRes.data ?? []}
        reserves={reserveRes.data ?? []}
        openNewOnMount={params.new === '1'}
        initialKind={initialKind}
        initialReserveId={params.reserve}
        initialBill={initialBill}
        profiles={profileCtx.activeProfiles.map(({ id, kind, name, color }) => ({ id, kind, name, color }))}
        defaultProfileId={profileId ?? profileCtx.pf?.id ?? ''}
        showProfileField={profileCtx.showSelector}
        showProfileTag={profileId === null}
        viewProfileId={profileId}
      />
    </div>
  );
}
