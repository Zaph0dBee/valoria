import Link from 'next/link';
import Form from 'next/form';
import { redirect } from 'next/navigation';
import { CircleAlert, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { accentInsensitivePattern } from '@/lib/search-pattern';
import { TransactionsClient, type InitialBill } from './transactions-client';
import type { TransactionKind } from '@/types/database';
import { getProfileContext } from '@/lib/profile-context';
import { defaultPaidDate, occurrenceDate } from '@/lib/planned-bills';
import { formatMonthName, todayISO } from '@/lib/format';
import { isMonth, lastDayOfMonth, shiftMonth } from '@/lib/report-period';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { loadRecommendationsSafe } from '@/lib/recommendations-data';
import type { Analysis } from '@/lib/recommendations';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_KINDS = new Set<TransactionKind>(['receita', 'despesa', 'reserva']);

// Igual ao limite de bulkSetCategory: "selecionar todos" nunca passa dele.
const PAGE_SIZE = 500;

type ListState = { m?: string; q?: string; sem?: boolean; p?: number; lista?: boolean };

function listHref({ m, q, sem, p, lista }: ListState): string {
  const query = new URLSearchParams();
  if (m) query.set('m', m);
  if (q) query.set('q', q);
  if (sem) query.set('sem_categoria', '1');
  if (p && p > 1) query.set('p', String(p));
  if (lista) query.set('vista', 'lista');
  const s = query.toString();
  return s ? `/transacoes?${s}` : '/transacoes';
}

export default async function TransacoesPage({
  searchParams,
}: {
  searchParams: Promise<{
    new?: string;
    kind?: string;
    reserve?: string;
    bill?: string;
    occ?: string;
    m?: string | string[];
    q?: string | string[];
    sem_categoria?: string | string[];
    p?: string | string[];
    vista?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  // ?bill=<conta>&occ=<vencimento>: abre o formulário preenchido para pagar a conta prevista.
  let initialBill: InitialBill | undefined;
  if (params.bill && params.occ && UUID_RE.test(params.bill) && /^\d{4}-\d{2}-\d{2}$/.test(params.occ)) {
    const { data: bill, error: billError } = await supabase
      .from('recurring_transactions')
      .select('id, name, kind, amount, day_of_month, starts_on, category_id, subcategory_id, profile_id')
      .eq('id', params.bill)
      .eq('active', true)
      .maybeSingle();
    if (billError) throw new Error(`Não foi possível carregar a conta prevista: ${billError.message}`);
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

  // Ano ou página absurdos no endereço (?m=0000-01, ?p=1e20) quebrariam a consulta: valem os padrões.
  const requestedMonth = isMonth(params.m) && params.m >= '1900-01' && params.m <= '2100-12' ? params.m : undefined;
  const month = requestedMonth ?? todayISO().slice(0, 7);
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  const uncategorized = params.sem_categoria === '1';
  const requestedPage = Number(params.p);
  const page = Number.isInteger(requestedPage) && requestedPage > 1 && requestedPage <= 10000 ? requestedPage : 1;
  // Busca e "sem categoria" procuram em todos os meses; sem filtro, a lista é a do mês.
  const filtered = q !== '' || uncategorized;
  const listView = params.vista === 'lista';
  // Sem filtro, o mês aparece agrupado por categoria (inteiro, sem páginas); ?vista=lista volta à lista.
  const wantsGrouped = !filtered && !listView && page === 1;
  const state: ListState = { m: requestedMonth, q, sem: uncategorized, lista: listView };
  const search = q && accentInsensitivePattern(q);

  const profileCtx = await getProfileContext();
  const profileId = profileCtx.active.mode === 'profile' ? profileCtx.active.profileId : null;

  let txQuery = supabase
    .from('transactions')
    .select('id, profile_id, counterpart_profile_id, transfer_reason, occurred_on, amount, kind, description, notes, category_id, subcategory_id, reserve_id, recurring_rule_id, recurring_occurrence_date, recurring_transactions(name), categories(name, color), reserves(name), financial_profiles!transactions_profile_id_fkey(name, color, kind)')
    .order('occurred_on', { ascending: false })
    .order('created_at', { ascending: false })
    // Desempate estável entre páginas: a importação grava várias linhas com o mesmo created_at.
    .order('id', { ascending: false })
    // Uma linha além da página diz se existe a próxima.
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  // A visão de um perfil inclui as transferências que ele RECEBE.
  if (profileId) txQuery = txQuery.or(`profile_id.eq.${profileId},counterpart_profile_id.eq.${profileId}`);
  if (!filtered) txQuery = txQuery.gte('occurred_on', `${month}-01`).lte('occurred_on', lastDayOfMonth(month));
  if (search) txQuery = txQuery.regexIMatch('description', search);
  if (uncategorized) txQuery = txQuery.is('category_id', null).in('kind', ['receita', 'despesa']);

  // O que falta conferir: receitas e despesas sem categoria, de qualquer mês. Com busca, só as que
  // ela acha: o número do botão e do filtro bate com a lista que ele abre.
  let uncategorizedQuery = supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .is('category_id', null)
    .in('kind', ['receita', 'despesa']);
  if (profileId) uncategorizedQuery = uncategorizedQuery.eq('profile_id', profileId);
  if (search) uncategorizedQuery = uncategorizedQuery.regexIMatch('description', search);

  // Em paralelo com o resto; descartada se o mês cair para a lista (>500).
  const analysisUserId = profileCtx.activeProfile?.user_id;
  const analysisPromise =
    wantsGrouped && profileId && analysisUserId ? loadRecommendationsSafe(supabase, analysisUserId, profileId, month) : null;
  const [txRes, catRes, subRes, reserveRes, uncategorizedRes] = await Promise.all([
    txQuery,
    supabase.from('categories').select('id, profile_id, name, kind, color').eq('archived', false).order('sort_order'),
    supabase.from('subcategories').select('id, category_id, name').eq('archived', false).order('sort_order'),
    supabase.from('reserves').select('id, name').eq('archived', false).order('created_at'),
    uncategorizedQuery,
  ]);
  // Erro do banco não pode virar lista vazia: vai para a tela de erro.
  const failed = [txRes, catRes, subRes, reserveRes, uncategorizedRes].find((res) => res.error)?.error;
  if (failed) throw new Error(`Não foi possível carregar os lançamentos: ${failed.message}`);

  const transactions = (txRes.data ?? []).slice(0, PAGE_SIZE);
  const hasMore = (txRes.data?.length ?? 0) > PAGE_SIZE;
  // Mês grande demais para agrupar inteiro: cai para a lista paginada, com aviso.
  const grouped = wantsGrouped && !hasMore;
  // Recomendações só agrupado e com um perfil escolhido (no Consolidado o agrupamento vem sem elas).
  let analysis: Analysis | null = null;
  if (grouped && analysisPromise) analysis = await analysisPromise;
  const uncategorizedCount = uncategorizedRes.count ?? 0;
  // Página que ficou vazia (ex.: tudo nela foi categorizado) ou que não existe: volta para a primeira.
  if (page > 1 && transactions.length === 0) redirect(listHref(state));

  const initialKind = VALID_KINDS.has(params.kind as TransactionKind)
    ? (params.kind as TransactionKind)
    : undefined;

  const monthLabel = formatMonthName(Number(month.slice(5)), Number(month.slice(0, 4))).toLowerCase();
  const emptyMessage = uncategorized
    ? q
      ? `Nenhum lançamento sem categoria com “${q}”.`
      : 'Nada sem categoria. Tudo conferido.'
    : q
      ? `Nenhum lançamento com “${q}”.`
      : `Nenhum lançamento em ${monthLabel}.`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-1">movimentação · {filtered ? 'todos os meses' : monthLabel}</p>
          <h1 className="font-display text-4xl tracking-tight">Lançamentos</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Receitas, despesas e aportes em um só lugar. Aportes podem atualizar suas metas automaticamente.
          </p>
        </div>
        {!filtered && (
          <nav aria-label="Mês" className="flex items-center self-start sm:self-auto rounded-md border border-input overflow-hidden">
            <Button variant="ghost" size="sm" asChild className="rounded-none">
              <Link href={listHref({ m: shiftMonth(month, -1), lista: listView })} aria-label="Mês anterior">‹</Link>
            </Button>
            <Button variant="ghost" size="sm" asChild className="rounded-none">
              <Link href={listHref({ lista: listView })}>hoje</Link>
            </Button>
            <Button variant="ghost" size="sm" asChild className="rounded-none">
              <Link href={listHref({ m: shiftMonth(month, 1), lista: listView })} aria-label="Próximo mês">›</Link>
            </Button>
          </nav>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Form action="/transacoes" role="search" className="flex w-full gap-2 sm:max-w-sm">
          {state.m && <input type="hidden" name="m" value={state.m} />}
          {uncategorized && <input type="hidden" name="sem_categoria" value="1" />}
          <Input
            key={q}
            name="q"
            type="search"
            defaultValue={q}
            maxLength={100}
            placeholder="Buscar pela descrição"
            aria-label="Buscar pela descrição, em todos os meses"
          />
          <Button type="submit" variant="outline">Buscar</Button>
        </Form>
        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          {(grouped || listView) && !filtered && (
            <Button asChild variant="ghost">
              <Link href={listHref({ m: requestedMonth, lista: grouped })}>
                {grouped ? 'Ver em lista' : 'Ver por categoria'}
              </Link>
            </Button>
          )}
          {uncategorizedCount > 0 && !uncategorized && (
            <Button asChild variant="outline">
              <Link href={listHref({ ...state, sem: true })}>
                <CircleAlert className="text-primary" aria-hidden />
                Sem categoria ({uncategorizedCount})
              </Link>
            </Button>
          )}
        </div>
      </div>

      {wantsGrouped && hasMore && (
        <p className="text-sm text-muted-foreground">
          Este mês tem mais de {PAGE_SIZE} lançamentos: eles aparecem em lista, sem o agrupamento por categoria.
        </p>
      )}

      {filtered && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Em todos os meses:</span>
          {uncategorized && (
            <FilterChip href={listHref({ ...state, sem: false })} label={`Sem categoria (${uncategorizedCount})`} />
          )}
          {q && <FilterChip href={listHref({ ...state, q: '' })} label={`“${q}”`} />}
        </div>
      )}

      <TransactionsClient
        key={`${month}|${q}|${uncategorized}|${page}|${grouped}`}
        initialTransactions={transactions}
        emptyMessage={emptyMessage}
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
        grouped={grouped ? { analysis } : undefined}
        pagination={
          (page > 1 || hasMore) && (
            <nav aria-label="Páginas" className="flex items-center justify-between gap-2">
              {page > 1 ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={listHref({ ...state, p: page - 1 })}>‹ Mais recentes</Link>
                </Button>
              ) : <span />}
              <span className="text-xs text-muted-foreground">Página {page}</span>
              {hasMore ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={listHref({ ...state, p: page + 1 })}>Mais antigos ›</Link>
                </Button>
              ) : <span />}
            </nav>
          )
        }
      />
    </div>
  );
}

function FilterChip({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={`Tirar o filtro ${label}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs hover:bg-primary/10"
    >
      {label}
      <X className="h-3 w-3" aria-hidden />
    </Link>
  );
}
