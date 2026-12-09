'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, Trash2, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/toaster';
import { bulkSetCategory, createTransaction, deleteTransaction, updateTransaction } from '@/actions/transactions';
import { createCategoryRule } from '@/actions/category-rules';
import { suggestOne } from '@/actions/suggestions';
import { bulkTarget, commonRuleHint } from '@/lib/bulk-category';
import { formatDate, formatMoney, lancamentos, todayISO } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProfileKind, TransactionKind } from '@/types/database';
import { profileLabel } from '@/lib/profile-selection';
import { TRANSFER_REASON_LABELS, transferView } from '@/lib/transfers';
import type { TransferReason } from '@/types/database';
import { parseMoney, formatMoneyInput } from '@/lib/money';

type Tx = {
  id: string;
  profile_id: string;
  counterpart_profile_id: string | null;
  transfer_reason: TransferReason | null;
  occurred_on: string;
  amount: number;
  kind: TransactionKind;
  description: string;
  notes: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  reserve_id: string | null;
  categories: { name: string; color: string } | null;
  reserves: { name: string } | null;
  financial_profiles: { name: string; color: string; kind: ProfileKind } | null;
  recurring_rule_id: string | null;
  recurring_occurrence_date: string | null;
  recurring_transactions: { name: string } | null;
};

/** Conta prevista a pagar, vinda de /transacoes?new=1&bill=…&occ=…. */
export type InitialBill = {
  rule_id: string;
  name: string;
  occurrence_date: string;
  amount: number;
  kind: TransactionKind;
  category_id: string | null;
  subcategory_id: string | null;
  profile_id: string;
  paid_on: string;
};

type BillLink = { rule_id: string; occurrence_date: string; name: string };

/** "Criar regra" oferecido depois da categoria em massa. */
type RuleOffer = { profile_id: string; category_id: string; subcategory_id: string | null; label: string; text: string };

const billLabel = (link: BillLink) =>
  `Pago como: ${link.name} de ${formatDate(link.occurrence_date, { month: 'long' })}`;

type Cat = { id: string; profile_id: string; name: string; kind: TransactionKind; color: string };
type ProfileOption = { id: string; kind: ProfileKind; name: string; color: string };
type Sub = { id: string; category_id: string; name: string };
type ReserveOption = { id: string; name: string };

const KIND_LABELS: Record<TransactionKind, string> = {
  receita: 'Receita',
  despesa: 'Despesa',
  reserva: 'Aporte',
  transferencia: 'Transferência',
};

export function TransactionsClient({
  initialTransactions,
  emptyMessage,
  categories,
  subcategories,
  reserves,
  openNewOnMount,
  initialKind,
  initialReserveId,
  initialBill,
  profiles,
  defaultProfileId,
  showProfileField,
  showProfileTag,
  viewProfileId,
  pagination,
}: {
  initialTransactions: Tx[];
  /** Texto da lista vazia (depende do mês e dos filtros). */
  emptyMessage: string;
  categories: Cat[];
  subcategories: Sub[];
  reserves: ReserveOption[];
  openNewOnMount: boolean;
  initialKind?: TransactionKind;
  initialReserveId?: string;
  initialBill?: InitialBill;
  profiles: ProfileOption[];
  defaultProfileId: string;
  /** Mostra o campo "Perfil" no formulário (só com 2+ perfis). */
  showProfileField: boolean;
  /** Mostra a etiqueta do perfil em cada lançamento (Consolidado). */
  showProfileTag: boolean;
  /** Perfil da visão atual (null no Consolidado): define o sinal das transferências. */
  viewProfileId: string | null;
  /** Navegação entre páginas, logo abaixo da lista (antes do espaço da barra fixa). */
  pagination?: React.ReactNode;
}) {
  const profileNames = Object.fromEntries(profiles.map((p) => [p.id, profileLabel(p)]));
  const transferOf = (tx: Tx) =>
    tx.kind === 'transferencia' && tx.counterpart_profile_id && tx.transfer_reason
      ? transferView(
          {
            profile_id: tx.profile_id,
            counterpart_profile_id: tx.counterpart_profile_id,
            transfer_reason: tx.transfer_reason,
            amount: Number(tx.amount),
          },
          viewProfileId,
          profileNames,
        )
      : null;
  const [open, setOpen] = React.useState(openNewOnMount);
  const [editing, setEditing] = React.useState<Tx | null>(null);
  // A conta da URL só vale para a primeira abertura; depois de fechar, "Novo lançamento" abre em branco.
  const [bill, setBill] = React.useState<InitialBill | undefined>(initialBill);
  const router = useRouter();
  const { toast } = useToast();

  function openNew() {
    setEditing(null);
    setBill(undefined);
    setOpen(true);
  }

  // Ao fechar, remove ?new=1&kind=…&reserve=… do endereço para que recarregar
  // a página não reabra o formulário.
  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setBill(undefined);
    if (!next && openNewOnMount) router.replace('/transacoes', { scroll: false });
  }

  function openEdit(tx: Tx) {
    setEditing(tx);
    setBill(undefined);
    setOpen(true);
  }

  async function handleDelete(id: string) {
    if (!confirm('Apagar este lançamento?')) return;
    const res = await deleteTransaction(id);
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro', description: res.error });
    } else {
      toast({ title: 'Lançamento apagado' });
      router.refresh();
    }
  }

  // Categoria em massa. Só linhas visíveis contam: uma linha apagada sai da seleção sozinha.
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [bulkCategoryId, setBulkCategoryId] = React.useState('');
  const [bulkSubId, setBulkSubId] = React.useState('');
  const [applying, setApplying] = React.useState(false);
  const [ruleOffer, setRuleOffer] = React.useState<RuleOffer | null>(null);
  const selectable = initialTransactions.filter((tx) => tx.kind !== 'transferencia');
  const selectedRows = selectable.filter((tx) => selected.has(tx.id));
  const allSelected = selectable.length > 0 && selectedRows.length === selectable.length;
  const target = bulkTarget(selectedRows);
  const bulkCategories = target
    ? categories.filter((c) => c.kind === target.kind && c.profile_id === target.profile_id)
    : [];
  // Escolhas que não servem mais para a seleção atual (outro tipo/perfil) contam como vazias.
  const bulkCategory = bulkCategories.find((c) => c.id === bulkCategoryId);
  const bulkSubs = bulkCategory ? subcategories.filter((s) => s.category_id === bulkCategory.id) : [];
  const bulkSub = bulkSubs.find((s) => s.id === bulkSubId);

  function toggleRow(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function applyBulk() {
    if (!target || !bulkCategory) return;
    setApplying(true);
    let res: Awaited<ReturnType<typeof bulkSetCategory>>;
    try {
      res = await bulkSetCategory({
        ids: selectedRows.map((tx) => tx.id),
        category_id: bulkCategory.id,
        subcategory_id: bulkSub?.id ?? null,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro',
        description: 'Não foi possível aplicar a categoria. Verifique a conexão e tente de novo.',
      });
      return;
    } finally {
      setApplying(false);
    }
    if ('error' in res) {
      toast({ variant: 'destructive', title: 'Erro', description: res.error });
      return;
    }
    toast({ title: `${lancamentos(res.count)} atualizado${res.count === 1 ? '' : 's'}` });
    const hint = commonRuleHint(selectedRows.map((tx) => tx.description));
    setRuleOffer(
      hint
        ? {
            profile_id: target.profile_id,
            category_id: bulkCategory.id,
            subcategory_id: bulkSub?.id ?? null,
            label: bulkSub ? `${bulkCategory.name} › ${bulkSub.name}` : bulkCategory.name,
            text: hint,
          }
        : null,
    );
    setSelected(new Set());
    setBulkCategoryId('');
    setBulkSubId('');
    router.refresh();
  }

  async function saveRule() {
    if (!ruleOffer) return;
    const res = await createCategoryRule({
      profile_id: ruleOffer.profile_id,
      text: ruleOffer.text,
      category_id: ruleOffer.category_id,
      subcategory_id: ruleOffer.subcategory_id,
    });
    if ('error' in res) {
      toast({ variant: 'destructive', title: 'Erro ao criar regra', description: res.error });
      return;
    }
    toast({
      title: 'Regra criada',
      description: `"${res.pattern}" vai sugerir essa categoria nas próximas importações e lançamentos.`,
    });
    setRuleOffer(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" />
          Novo lançamento
        </Button>
      </div>

      {(selectedRows.length > 0 || ruleOffer) && (
        // Presa no rodapé da tela: aparecer não empurra as linhas, então o clique seguinte no mesmo
        // lugar não marca outra linha. No computador fica centrada sob a lista, longe das caixinhas.
        <div className="fixed inset-x-3 bottom-3 z-30 space-y-2 rounded-lg border bg-background p-3 shadow-lg md:bottom-4 md:left-[16.5rem] md:right-6 md:mx-auto md:max-w-xl">
          {selectedRows.length > 0 ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium" aria-live="polite">
                  {selectedRows.length} selecionado{selectedRows.length === 1 ? '' : 's'}
                </p>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Limpar seleção
                </Button>
              </div>
              {target ? (
                <div className="flex flex-wrap gap-2">
                  <Select
                    value={bulkCategory?.id ?? ''}
                    onValueChange={(value) => {
                      setBulkCategoryId(value);
                      setBulkSubId('');
                    }}
                  >
                    <SelectTrigger
                      aria-label="Categoria para os selecionados"
                      className="w-auto min-w-[9rem] flex-1 sm:w-60 sm:flex-none"
                    >
                      <SelectValue placeholder="Escolha a categoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {bulkCategories.length === 0 && (
                        <div className="px-2 py-3 text-sm text-muted-foreground">
                          Nenhuma categoria de {KIND_LABELS[target.kind].toLowerCase()}
                        </div>
                      )}
                      {bulkCategories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          <span className="inline-flex items-center gap-2">
                            <span className="swatch h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                            {c.name}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {bulkSubs.length > 0 && (
                    <Select value={bulkSub?.id ?? 'none'} onValueChange={(value) => setBulkSubId(value === 'none' ? '' : value)}>
                      <SelectTrigger
                        aria-label="Subcategoria para os selecionados"
                        className="w-auto min-w-[9rem] flex-1 sm:w-48 sm:flex-none"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Sem subcategoria</SelectItem>
                        {bulkSubs.map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Button onClick={applyBulk} disabled={!bulkCategory || applying} className="shrink-0">
                    {applying ? 'Aplicando…' : 'Aplicar'}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Para aplicar uma categoria, selecione só receitas, só despesas ou só aportes
                  {showProfileTag ? ' de um mesmo perfil' : ''}.
                </p>
              )}
            </>
          ) : ruleOffer && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span id="rule-offer" className="inline-flex flex-wrap items-center gap-2">
                <span>
                  Sempre usar <strong className="font-medium">{ruleOffer.label}</strong> para descrições com
                </span>
                <Input
                  value={ruleOffer.text}
                  onChange={(e) => setRuleOffer({ ...ruleOffer, text: e.target.value })}
                  aria-label="Trecho da descrição para a regra"
                  className="h-9 w-40"
                />
              </span>
              {/* O botão "Aplicar" sumiu: o foco vem para cá em vez de se perder. */}
              <Button size="sm" onClick={saveRule} autoFocus aria-describedby="rule-offer">
                Criar regra
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRuleOffer(null)}>
                Agora não
              </Button>
            </div>
          )}
        </div>
      )}

      {initialTransactions.length === 0 ? (
        <div className="border border-dashed rounded-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">{emptyMessage}</p>
        </div>
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 p-0 sm:pl-2">
                  {/* A label inteira (40×44px) é o alvo do toque, não só a caixinha de 16px. */}
                  <label className="flex h-11 w-10 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos"
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = selectedRows.length > 0 && !allSelected;
                      }}
                      onChange={(e) => setSelected(new Set(e.target.checked ? selectable.map((tx) => tx.id) : []))}
                      disabled={selectable.length === 0}
                      className="h-4 w-4 accent-current"
                    />
                  </label>
                </TableHead>
                <TableHead className="hidden sm:table-cell w-[100px]">Data</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead className="hidden sm:table-cell">Categoria / destino</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead className="w-10 sm:w-[80px]"><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {initialTransactions.map((tx) => (
                <TableRow key={tx.id} data-state={selected.has(tx.id) ? 'selected' : undefined}>
                  <TableCell className="p-0 sm:pl-2">
                    {tx.kind !== 'transferencia' && (
                      <label className="flex h-11 w-10 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${tx.description}`}
                          checked={selected.has(tx.id)}
                          onChange={(e) => toggleRow(tx.id, e.target.checked)}
                          className="h-4 w-4 accent-current"
                        />
                      </label>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell num text-muted-foreground text-xs">
                    {formatDate(tx.occurred_on, { day: '2-digit', month: '2-digit', year: '2-digit' })}
                  </TableCell>
                  {/* Palavra longa quebra no celular: a coluna da seleção não empurra valor e ações para fora. */}
                  <TableCell className="font-medium pl-1 pr-2 sm:px-4 [overflow-wrap:anywhere]">
                    {tx.description}
                    <span className="sm:hidden mt-1 block text-[11px] font-normal text-muted-foreground num">
                      {formatDate(tx.occurred_on, { day: '2-digit', month: '2-digit', year: '2-digit' })}
                      {' · '}
                      {tx.categories?.name ?? 'Sem categoria'}
                      {tx.kind === 'reserva' && tx.reserves ? ` · ${tx.reserves.name}` : ''}
                      {showProfileTag && tx.financial_profiles ? ` · ${profileLabel(tx.financial_profiles)}` : ''}
                      {transferOf(tx) ? ` · ${transferOf(tx)!.label}` : ''}
                    </span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <div className="flex flex-col gap-1">
                      {showProfileTag && tx.financial_profiles && (
                        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border/70 px-2 py-0.5 text-[11px] text-muted-foreground">
                          <span className="swatch h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tx.financial_profiles.color }} />
                          {profileLabel(tx.financial_profiles)}
                        </span>
                      )}
                      {transferOf(tx) ? (
                        <span className="text-xs">{transferOf(tx)!.label}</span>
                      ) : tx.categories ? (
                        <span className="inline-flex items-center gap-2 text-xs">
                          <span
                            className="swatch h-2 w-2 rounded-full"
                            style={{ backgroundColor: tx.categories.color }}
                          />
                          {tx.categories.name}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sem categoria</span>
                      )}
                      {tx.kind === 'reserva' && tx.reserves && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Target className="h-3 w-3" />
                          {tx.reserves.name}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className={cn(
                      'text-right num font-medium whitespace-nowrap px-2 sm:px-4',
                      tx.kind === 'receita' && 'text-positive',
                      tx.kind === 'despesa' && 'text-destructive',
                      tx.kind === 'reserva' && 'text-primary',
                      transferOf(tx)?.sign === 1 && 'text-positive',
                      transferOf(tx)?.sign === -1 && 'text-destructive',
                      transferOf(tx)?.sign === 0 && 'text-muted-foreground',
                    )}
                  >
                    {transferOf(tx)
                      ? transferOf(tx)!.sign === 1 ? '+' : transferOf(tx)!.sign === -1 ? '−' : ''
                      : tx.kind === 'despesa' || tx.kind === 'reserva' ? '−' : '+'}
                    {formatMoney(Number(tx.amount))}
                  </TableCell>
                  <TableCell className="pl-0 pr-2 sm:px-4">
                    <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => openEdit(tx)}
                        aria-label={`Editar ${tx.description}`}
                        title="Editar"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDelete(tx.id)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Apagar ${tx.description}`}
                        title="Apagar"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {pagination}
      {/* Espaço para a barra fixa não cobrir as últimas linhas nem as páginas. */}
      {(selectedRows.length > 0 || ruleOffer) && <div className="h-40" aria-hidden />}

      <TransactionDialog
        open={open}
        onOpenChange={handleOpenChange}
        categories={categories}
        subcategories={subcategories}
        reserves={reserves}
        editing={editing}
        initialKind={initialKind}
        initialReserveId={initialReserveId}
        initialBill={bill}
        profiles={profiles}
        defaultProfileId={defaultProfileId}
        showProfileField={showProfileField}
      />
    </div>
  );
}

function TransactionDialog({
  open,
  onOpenChange,
  categories,
  subcategories,
  reserves,
  editing,
  initialKind,
  initialReserveId,
  initialBill,
  profiles,
  defaultProfileId,
  showProfileField,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  categories: Cat[];
  subcategories: Sub[];
  reserves: ReserveOption[];
  editing: Tx | null;
  initialKind?: TransactionKind;
  initialReserveId?: string;
  initialBill?: InitialBill;
  profiles: ProfileOption[];
  defaultProfileId: string;
  showProfileField: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(false);
  const [kind, setKind] = React.useState<TransactionKind>(editing?.kind ?? initialKind ?? 'despesa');
  const [categoryId, setCategoryId] = React.useState<string>(editing?.category_id ?? '');
  const [subcategoryId, setSubcategoryId] = React.useState<string>(editing?.subcategory_id ?? '');
  const [reserveId, setReserveId] = React.useState<string>(editing?.reserve_id ?? initialReserveId ?? '');
  const [profileId, setProfileId] = React.useState<string>(editing?.profile_id ?? defaultProfileId);
  const [counterpartId, setCounterpartId] = React.useState<string>(editing?.counterpart_profile_id ?? '');
  const [reason, setReason] = React.useState<TransferReason | ''>(editing?.transfer_reason ?? '');
  const [link, setLink] = React.useState<BillLink | null>(null);
  const [suggested, setSuggested] = React.useState(false);
  const descRef = React.useRef<HTMLInputElement>(null);
  // Valores atuais para a resposta atrasada da sugestão conferir se nada mudou.
  const live = React.useRef({ kind, profileId, categoryId });
  React.useEffect(() => {
    live.current = { kind, profileId, categoryId };
  });
  const selectedProfile = profiles.find((p) => p.id === profileId);
  const isCompany = selectedProfile?.kind === 'pj';
  const isTransfer = kind === 'transferencia';
  const pf = profiles.find((p) => p.kind === 'pf');
  const firstCompany = profiles.find((p) => p.kind === 'pj');

  // Ao escolher o motivo, ajusta origem e destino para a direção válida.
  function chooseReason(next: TransferReason) {
    setReason(next);
    if (next === 'pro_labore' || next === 'lucros') {
      const origin = isCompany ? profileId : firstCompany?.id ?? profileId;
      setProfileId(origin);
      setCounterpartId(pf?.id ?? '');
    } else if (next === 'aporte_capital') {
      const company = isCompany ? profileId : counterpartId || firstCompany?.id || '';
      setProfileId(pf?.id ?? profileId);
      setCounterpartId(company);
    }
  }

  React.useEffect(() => {
    if (open) {
      const bill = editing ? undefined : initialBill;
      const nextKind = editing?.kind ?? bill?.kind ?? initialKind ?? 'despesa';
      const suggestedReserve = !editing && nextKind === 'reserva' && reserves.some((r) => r.id === initialReserveId)
        ? initialReserveId ?? ''
        : '';
      const nextProfile = editing?.profile_id ?? bill?.profile_id ?? defaultProfileId;
      const nextProfileIsCompany = profiles.find((p) => p.id === nextProfile)?.kind === 'pj';
      setProfileId(nextProfile);
      setKind(nextProfileIsCompany && nextKind === 'reserva' ? 'despesa' : nextKind);
      setCategoryId(editing?.category_id ?? bill?.category_id ?? '');
      setSubcategoryId(editing?.subcategory_id ?? bill?.subcategory_id ?? '');
      setSuggested(false);
      setLink(
        editing
          ? editing.recurring_rule_id && editing.recurring_occurrence_date
            ? {
                rule_id: editing.recurring_rule_id,
                occurrence_date: editing.recurring_occurrence_date,
                name: editing.recurring_transactions?.name ?? 'conta prevista',
              }
            : null
          : bill
            ? { rule_id: bill.rule_id, occurrence_date: bill.occurrence_date, name: bill.name }
            : null,
      );
      setReserveId(editing?.reserve_id ?? suggestedReserve);
      setCounterpartId(editing?.counterpart_profile_id ?? '');
      setReason(editing?.transfer_reason ?? '');
    }
  }, [open, editing, initialKind, initialReserveId, initialBill, reserves, defaultProfileId, profiles]);

  const filteredCategories = categories.filter((c) => c.kind === kind && c.profile_id === profileId);
  const filteredSubs = subcategories.filter((s) => s.category_id === categoryId);

  // Descrição preenchida e categoria vazia: sugere por regra ou histórico, sem trocar o que a pessoa escolheu.
  async function suggestCategory() {
    const description = descRef.current?.value.trim() ?? '';
    if (!description || categoryId || isTransfer || !profileId) return;
    const asked = { kind, profileId };
    const res = await suggestOne({ profile_id: profileId, kind, description });
    if (!('suggestion' in res) || !res.suggestion) return;
    const now = live.current;
    if (
      now.kind !== asked.kind ||
      now.profileId !== asked.profileId ||
      now.categoryId ||
      (descRef.current?.value.trim() ?? '') !== description
    ) {
      return;
    }
    setCategoryId(res.suggestion.category_id);
    setSubcategoryId(res.suggestion.subcategory_id ?? '');
    setSuggested(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    const payload = {
      profile_id: profileId,
      occurred_on: fd.get('occurred_on') as string,
      amount: parseMoney(fd.get('amount')) ?? Number.NaN,
      kind,
      category_id: isTransfer ? null : categoryId || null,
      subcategory_id: isTransfer ? null : subcategoryId || null,
      reserve_id: kind === 'reserva' ? reserveId || null : null,
      counterpart_profile_id: isTransfer ? counterpartId || null : null,
      transfer_reason: isTransfer ? reason || null : null,
      description: fd.get('description') as string,
      notes: (fd.get('notes') as string) || null,
      recurring_rule_id: link?.rule_id ?? null,
      recurring_occurrence_date: link?.occurrence_date ?? null,
    };

    let res: Awaited<ReturnType<typeof createTransaction | typeof updateTransaction>>;
    try {
      res = editing ? await updateTransaction(editing.id, payload) : await createTransaction(payload);
    } catch {
      toast({ variant: 'destructive', title: 'Erro', description: 'Não foi possível salvar. Verifique a conexão e tente de novo.' });
      return;
    } finally {
      setLoading(false);
    }
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro', description: res.error });
      return;
    }
    toast({
      title: editing
        ? 'Lançamento atualizado'
        : kind === 'reserva'
          ? 'Aporte registrado'
          : isTransfer
            ? 'Transferência registrada'
            : 'Lançamento criado',
      description: kind === 'reserva' && reserveId ? 'O progresso da meta foi atualizado automaticamente.' : undefined,
    });
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar lançamento' : 'Novo lançamento'}</DialogTitle>
          <DialogDescription>
            Receitas entram no caixa, despesas reduzem o resultado e aportes constroem patrimônio.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {showProfileField && (
            <div className="space-y-2">
              <Label>{isTransfer ? 'De' : 'Perfil'}</Label>
              <Select
                value={profileId}
                onValueChange={(value) => {
                  setProfileId(value);
                  setCategoryId('');
                  setSubcategoryId('');
                  setSuggested(false);
                  if (profiles.find((p) => p.id === value)?.kind === 'pj' && kind === 'reserva') {
                    setKind('despesa');
                    setReserveId('');
                  }
                }}
              >
                <SelectTrigger aria-label="Perfil">
                  <SelectValue placeholder="Escolha o perfil" />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className="inline-flex items-center gap-2">
                        <span className="swatch h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                        {profileLabel(p)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div>
            <Label className="mb-2 block">Tipo</Label>
            <div className={cn('grid gap-2', showProfileField ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
              {(showProfileField
                ? (['receita', 'despesa', 'reserva', 'transferencia'] as const)
                : (['receita', 'despesa', 'reserva'] as const)
              ).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={k === 'reserva' && isCompany}
                  title={k === 'reserva' && isCompany ? 'Empresas não fazem aporte em metas' : undefined}
                  onClick={() => {
                    setKind(k);
                    setCategoryId('');
                    setSubcategoryId('');
                    setSuggested(false);
                    if (k !== 'reserva') setReserveId('');
                    if (k !== 'transferencia') {
                      setCounterpartId('');
                      setReason('');
                    }
                  }}
                  className={cn(
                    'py-2 px-3 rounded-md border text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    kind === k
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input hover:bg-muted',
                  )}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="occurred_on">Data</Label>
              <Input
                id="occurred_on"
                name="occurred_on"
                type="date"
                defaultValue={editing?.occurred_on ?? initialBill?.paid_on ?? todayISO()}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="amount">Valor (R$)</Label>
              <Input
                id="amount"
                name="amount"
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                defaultValue={formatMoneyInput(editing?.amount ?? initialBill?.amount)}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Descrição</Label>
            <Input
              id="description"
              name="description"
              ref={descRef}
              defaultValue={editing?.description ?? initialBill?.name ?? ''}
              placeholder={kind === 'reserva' ? 'Ex.: Aporte mensal' : 'Ex.: Supermercado'}
              onBlur={suggestCategory}
              required
            />
            {link && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{billLabel(link)}</span>
                <button type="button" className="underline hover:text-foreground" onClick={() => setLink(null)}>
                  desligar
                </button>
              </p>
            )}
          </div>

          {isTransfer && (
            <div className="grid grid-cols-2 gap-4 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="space-y-2">
                <Label>Motivo</Label>
                <Select value={reason} onValueChange={(v) => chooseReason(v as TransferReason)}>
                  <SelectTrigger aria-label="Motivo">
                    <SelectValue placeholder="Escolha" />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TRANSFER_REASON_LABELS) as TransferReason[]).map((r) => (
                      <SelectItem key={r} value={r}>
                        {r === 'outro' ? 'Outro' : TRANSFER_REASON_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Para</Label>
                <Select value={counterpartId} onValueChange={setCounterpartId}>
                  <SelectTrigger aria-label="Para">
                    <SelectValue placeholder="Destino" />
                  </SelectTrigger>
                  <SelectContent>
                    {profiles
                      .filter((p) => p.id !== profileId)
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {profileLabel(p)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">
                Pró-labore e lucros vão da empresa para você; aporte de capital vai de você para a empresa.
                Lançado uma vez, aparece nos dois perfis e não conta em dobro no Consolidado.
              </p>
            </div>
          )}

          {kind === 'reserva' && (
            <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <Label>Destino do aporte</Label>
              <Select value={reserveId} onValueChange={setReserveId}>
                <SelectTrigger>
                  <SelectValue placeholder="Vincular a uma meta (opcional)" />
                </SelectTrigger>
                <SelectContent>
                  {reserves.length === 0 ? (
                    <div className="px-2 py-3 text-sm text-muted-foreground">
                      Crie uma meta para acompanhar o aporte automaticamente.
                    </div>
                  ) : (
                    reserves.map((reserve) => (
                      <SelectItem key={reserve.id} value={reserve.id}>{reserve.name}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Ao vincular, este valor entra automaticamente no progresso da meta.
              </p>
            </div>
          )}

          {!isTransfer && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>
                Categoria
                {suggested && <span className="ml-2 text-xs font-normal text-muted-foreground">sugerida</span>}
              </Label>
              <Select
                value={categoryId}
                onValueChange={(value) => {
                  setCategoryId(value);
                  setSubcategoryId('');
                  setSuggested(false);
                }}
              >
                <SelectTrigger aria-label="Categoria">
                  <SelectValue placeholder="Sem categoria" />
                </SelectTrigger>
                <SelectContent>
                  {filteredCategories.length === 0 && (
                    <div className="px-2 py-3 text-sm text-muted-foreground">
                      Nenhuma categoria de {KIND_LABELS[kind].toLowerCase()}
                    </div>
                  )}
                  {filteredCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="inline-flex items-center gap-2">
                        <span className="swatch h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                        {c.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Subcategoria</Label>
              <Select value={subcategoryId} onValueChange={setSubcategoryId} disabled={!categoryId}>
                <SelectTrigger aria-label="Subcategoria">
                  <SelectValue placeholder="Opcional" />
                </SelectTrigger>
                <SelectContent>
                  {filteredSubs.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="notes">Observações</Label>
            <Input id="notes" name="notes" defaultValue={editing?.notes ?? ''} placeholder="Opcional" />
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Salvando…' : editing ? 'Atualizar' : kind === 'reserva' ? 'Registrar aporte' : 'Salvar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
