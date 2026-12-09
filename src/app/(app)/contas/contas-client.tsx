'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, MoreHorizontal, Pencil, Pause, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/toaster';
import {
  createPlannedBill,
  deletePlannedBill,
  linkTransactionToBill,
  listLinkCandidates,
  setPlannedBillActive,
  updatePlannedBill,
} from '@/actions/planned-bills';
import { formatDate, formatMoney } from '@/lib/format';
import { formatMoneyInput, parseMoney } from '@/lib/money';
import { isMonthStart, type BillStatus } from '@/lib/planned-bills';

export type BillItem = {
  id: string;
  profile_id: string;
  profile_name: string;
  name: string;
  kind: 'despesa' | 'receita';
  amount: number;
  day_of_month: number;
  starts_on: string;
  active: boolean;
  category_id: string | null;
  category_name: string | null;
};
type Row = {
  bill: BillItem;
  date: string;
  status: BillStatus;
  paid: { amount: number; occurred_on: string } | null;
};
type Totals = { previsto: number; jaPago: number; faltaPagar: number; receitasPrevistas: number };
type Cat = { id: string; profile_id: string; name: string; kind: string };
type Candidate = { id: string; occurred_on: string; amount: number; description: string };

const STATUS_LABEL: Record<BillStatus, string> = { paga: 'Paga', atrasada: 'Atrasada', a_vencer: 'A vencer' };
const STATUS_CLASS: Record<BillStatus, string> = {
  paga: 'text-emerald-700 dark:text-emerald-400',
  atrasada: 'text-destructive',
  a_vencer: 'text-muted-foreground',
};

export function ContasClient({
  rows,
  paused,
  totals,
  profiles,
  categories,
  showProfile,
  currentMonthValue,
}: {
  rows: Row[];
  paused: BillItem[];
  totals: Totals;
  profiles: { id: string; label: string }[];
  categories: Cat[];
  showProfile: boolean;
  currentMonthValue: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<BillItem | null>(null);
  const [linking, setLinking] = React.useState<Row | null>(null);

  async function run(action: () => Promise<{ error?: string }>, ok: string) {
    const res = await action();
    if (res.error) toast({ variant: 'destructive', title: 'Erro', description: res.error });
    else {
      toast({ title: ok });
      router.refresh();
    }
  }

  function remove(b: BillItem) {
    if (!confirm(`Excluir "${b.name}"? Os lançamentos já pagos continuam; só perdem a ligação com a conta.`)) return;
    void run(() => deletePlannedBill(b.id), 'Conta excluída');
  }

  function menu(b: BillItem) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Ações de ${b.name}`}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => { setEditing(b); setFormOpen(true); }}>
            <Pencil className="h-4 w-4" /> Editar
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => run(() => setPlannedBillActive(b.id, !b.active), b.active ? 'Conta pausada' : 'Conta reativada')}
          >
            {b.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {b.active ? 'Pausar' : 'Reativar'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => remove(b)} className="text-destructive">
            <Trash2 className="h-4 w-4" /> Excluir
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const empty = rows.length === 0 && paused.length === 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Total label="Previsto" value={totals.previsto} />
        <Total label="Já pago" value={totals.jaPago} />
        <Total label="Falta pagar" value={totals.faltaPagar} />
        <Total label="Receitas previstas" value={totals.receitasPrevistas} />
      </div>

      <div className="flex justify-end">
        <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
          <Plus className="h-4 w-4" />
          Nova conta
        </Button>
      </div>

      {empty ? (
        <div className="border border-dashed rounded-lg py-16 px-4 text-center">
          <p className="text-sm text-muted-foreground">
            Cadastre aluguel, escola, DAS, salário… e o Valoria avisa o que falta pagar e reconhece no extrato.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {rows.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhuma conta com vencimento neste mês.</p>
          )}
          {rows.map((r) => (
            <Card key={r.bill.id} className="p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="w-14 text-sm num text-muted-foreground">{formatDate(r.date, { day: '2-digit', month: '2-digit' })}</div>
              <div className="flex-1 min-w-[10rem]">
                <p className="font-medium">{r.bill.name}</p>
                <p className="text-xs text-muted-foreground">
                  {r.bill.kind === 'receita' ? 'Receita' : 'Despesa'}
                  {showProfile && ` · ${r.bill.profile_name}`}
                  {r.bill.category_name && ` · ${r.bill.category_name}`}
                </p>
              </div>
              <div className="text-right">
                <p className="num">{formatMoney(r.bill.amount)}</p>
                <p className={`text-xs ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</p>
              </div>
              {r.paid ? (
                <Link href={`/transacoes?m=${r.paid.occurred_on.slice(0, 7)}`} className="text-xs text-muted-foreground underline num">
                  {formatMoney(r.paid.amount)} em {formatDate(r.paid.occurred_on)}
                </Link>
              ) : (
                <div className="flex gap-2">
                  <Button size="sm" asChild>
                    <Link href={`/transacoes?new=1&bill=${r.bill.id}&occ=${r.date}`}>Marcar como paga</Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setLinking(r)}>
                    Já está nos lançamentos
                  </Button>
                </div>
              )}
              {menu(r.bill)}
            </Card>
          ))}
        </div>
      )}

      {paused.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Contas pausadas ({paused.length})</summary>
          <div className="mt-2 space-y-2">
            {paused.map((b) => (
              <Card key={b.id} className="p-3 flex items-center gap-4">
                <div className="flex-1">
                  <p className="font-medium">{b.name}</p>
                  <p className="text-xs text-muted-foreground">
                    dia {b.day_of_month}{showProfile && ` · ${b.profile_name}`}
                  </p>
                </div>
                <span className="num">{formatMoney(b.amount)}</span>
                {menu(b)}
              </Card>
            ))}
          </div>
        </details>
      )}

      <BillFormDialog
        key={editing?.id ?? 'new'}
        open={formOpen}
        onOpenChange={setFormOpen}
        bill={editing}
        profiles={profiles}
        categories={categories}
        currentMonthValue={currentMonthValue}
      />
      <LinkDialog row={linking} onClose={() => setLinking(null)} />
    </div>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="eyebrow mb-1">{label}</p>
      <p className="num font-display text-xl">{formatMoney(value)}</p>
    </Card>
  );
}

function BillFormDialog({
  open,
  onOpenChange,
  bill,
  profiles,
  categories,
  currentMonthValue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bill: BillItem | null;
  profiles: { id: string; label: string }[];
  categories: Cat[];
  currentMonthValue: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(false);
  const [profileId, setProfileId] = React.useState(bill?.profile_id ?? profiles[0]?.id ?? '');
  const [kind, setKind] = React.useState<'despesa' | 'receita'>(bill?.kind ?? 'despesa');
  const cats = categories.filter((c) => c.profile_id === profileId && c.kind === kind);
  const [categoryId, setCategoryId] = React.useState(
    cats.some((c) => c.id === bill?.category_id) ? (bill?.category_id ?? '') : '',
  );

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const amount = parseMoney(fd.get('amount'));
    if (amount === null) {
      toast({ variant: 'destructive', title: 'Erro', description: 'Valor inválido' });
      return;
    }
    const month = String(fd.get('starts_on') ?? '');
    if (!isMonthStart(`${month}-01`)) {
      toast({ variant: 'destructive', title: 'Erro', description: 'Início inválido: use mês e ano (AAAA-MM)' });
      return;
    }
    const fields = {
      name: String(fd.get('name') ?? ''),
      kind,
      amount,
      day_of_month: Number(fd.get('day_of_month')),
      starts_on: `${month}-01`,
      category_id: categoryId || null,
      subcategory_id: null,
    };
    setLoading(true);
    let res;
    try {
      res = bill
        ? await updatePlannedBill(bill.id, fields)
        : await createPlannedBill({ profile_id: profileId, ...fields });
    } catch {
      res = { error: 'Não foi possível salvar. Tente novamente.' };
    } finally {
      setLoading(false);
    }
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro', description: res.error });
      return;
    }
    toast({ title: bill ? 'Conta atualizada' : 'Conta cadastrada' });
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{bill ? 'Editar conta' : 'Nova conta fixa'}</DialogTitle>
          <DialogDescription>Uma conta que se repete todo mês, no mesmo dia.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {profiles.length > 1 && !bill && (
            <div className="space-y-2">
              <Label htmlFor="profile">Perfil</Label>
              <Select value={profileId} onValueChange={(v) => { setProfileId(v); setCategoryId(''); }}>
                <SelectTrigger id="profile"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {profiles.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" defaultValue={bill?.name} maxLength={80} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="kind">Tipo</Label>
              <Select value={kind} onValueChange={(v) => { setKind(v as 'despesa' | 'receita'); setCategoryId(''); }}>
                <SelectTrigger id="kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="despesa">Despesa</SelectItem>
                  <SelectItem value="receita">Receita</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="amount">Valor (R$)</Label>
              <Input id="amount" name="amount" inputMode="decimal" defaultValue={bill ? formatMoneyInput(bill.amount) : ''} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="day_of_month">Dia do mês</Label>
              <Input id="day_of_month" name="day_of_month" type="number" min={1} max={31} defaultValue={bill?.day_of_month} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="starts_on">Começa em</Label>
              <Input id="starts_on" name="starts_on" type="month" placeholder="AAAA-MM" pattern="\d{4}-\d{2}" defaultValue={bill ? bill.starts_on.slice(0, 7) : currentMonthValue} required />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="category_id">Categoria</Label>
            <Select value={categoryId || 'none'} onValueChange={(v) => setCategoryId(v === 'none' ? '' : v)}>
              <SelectTrigger id="category_id"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem categoria</SelectItem>
                {cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={loading}>{loading ? 'Salvando…' : 'Salvar'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkDialog({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [candidates, setCandidates] = React.useState<Candidate[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const ruleId = row?.bill.id;
  const date = row?.date;

  React.useEffect(() => {
    if (!ruleId || !date) return;
    let cancelled = false;
    setCandidates(null);
    listLinkCandidates({ rule_id: ruleId, occurrence_date: date })
      .then((res) => {
        if (cancelled) return;
        if ('error' in res && res.error) {
          toast({ variant: 'destructive', title: 'Erro', description: res.error });
          setCandidates([]);
        } else setCandidates(res.candidates ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        toast({ variant: 'destructive', title: 'Erro', description: 'Não foi possível buscar os lançamentos' });
        setCandidates([]);
      });
    return () => { cancelled = true; };
  }, [ruleId, date, toast]);

  async function link(transactionId: string) {
    if (!ruleId || !date) return;
    setBusy(true);
    let res;
    try {
      res = await linkTransactionToBill({ transaction_id: transactionId, rule_id: ruleId, occurrence_date: date });
    } catch {
      res = { error: 'Não foi possível ligar o lançamento. Tente novamente.' };
    } finally {
      setBusy(false);
    }
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro', description: res.error });
      return;
    }
    toast({ title: 'Lançamento ligado à conta' });
    onClose();
    router.refresh();
  }

  return (
    <Dialog open={row !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Já está nos lançamentos</DialogTitle>
          <DialogDescription>
            {row && `Escolha o lançamento que pagou ${row.bill.name} (${formatDate(row.date)}).`}
          </DialogDescription>
        </DialogHeader>
        {candidates === null ? (
          <p className="text-sm text-muted-foreground">Procurando…</p>
        ) : candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum lançamento parecido a até 31 dias do vencimento</p>
        ) : (
          <ul className="space-y-2">
            {candidates.map((c) => (
              <li key={c.id} className="flex items-center gap-3 border rounded-md p-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{c.description}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(c.occurred_on)}</p>
                </div>
                <span className="num text-sm">{formatMoney(c.amount)}</span>
                <Button size="sm" disabled={busy} onClick={() => link(c.id)}>Ligar</Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
