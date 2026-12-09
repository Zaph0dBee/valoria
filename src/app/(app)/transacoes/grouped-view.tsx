'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/toaster';
import { decideRecommendation } from '@/actions/spending-actions';
import { formatMoney, formatMonthName, lancamentos } from '@/lib/format';
import { groupTransactions, recommendationsForGroup, TRANSFERS } from '@/lib/group-transactions';
import { shiftMonth } from '@/lib/report-period';
import type { Analysis, DoneView, RecAction, Recommendation } from '@/lib/recommendations';
import { cn } from '@/lib/utils';

type GroupTx = {
  id: string;
  kind: string;
  amount: number;
  category_id: string | null;
  categories: { name: string; color: string } | null;
};

const ACTION_LABELS: Record<RecAction, string> = { substituir: 'Substituir', diminuir: 'Diminuir', cortar: 'Cortar' };
const ACTION_STYLES: Record<RecAction, string> = {
  substituir: 'border-primary/30 bg-primary/5 text-primary',
  diminuir: 'border-border bg-muted text-foreground',
  cortar: 'border-destructive/30 bg-destructive/5 text-destructive',
};

const monthText = (ym: string) => formatMonthName(Number(ym.slice(5)), Number(ym.slice(0, 4))).toLowerCase();

/** Lançamentos do mês agrupados por categoria, com as recomendações do perfil (null no Consolidado). */
export function GroupedView<T extends GroupTx>({
  transactions,
  renderRow,
  onHide,
  profileId,
  analysis,
  emptyMessage,
}: {
  transactions: T[];
  renderRow: (tx: T) => React.ReactNode;
  /** Grupo fechado: os lançamentos dele saem da seleção (só o que está visível conta). */
  onHide: (ids: string[]) => void;
  profileId: string | null;
  analysis: Analysis | null;
  emptyMessage: string;
}) {
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const groups = groupTransactions(transactions);
  const recs = analysis?.recommendations ?? [];

  function toggle(key: string, ids: string[]) {
    const closing = open.has(key);
    setOpen((prev) => {
      const next = new Set(prev);
      if (closing) next.delete(key);
      else next.add(key);
      return next;
    });
    if (closing) onHide(ids);
  }

  return (
    <div className="space-y-4">
      {profileId && analysis && analysis.done.length > 0 && (
        <DoneBlock done={analysis.done} totalSavings={analysis.totalSavings} />
      )}
      {groups.length === 0 ? (
        <div className="border border-dashed rounded-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">{emptyMessage}</p>
        </div>
      ) : (
        <div className="border rounded-lg divide-y">
          {groups.map((g) => {
            const isOpen = open.has(g.key);
            const { diminuir, targets, inTargets } = recommendationsForGroup(recs, g.key);
            const panelId = `grupo-${g.key}`;
            return (
              <div key={g.key}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggle(g.key, g.txs.map((tx) => tx.id))}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform', isOpen && 'rotate-90')} aria-hidden />
                    {g.color && <span className="swatch h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: g.color }} />}
                    <span className="font-medium [overflow-wrap:anywhere]">{g.name}</span>
                    <span className="whitespace-nowrap text-xs text-muted-foreground">{lancamentos(g.count)}</span>
                  </button>
                  {targets.length > 0 && (
                    <span className="whitespace-nowrap text-xs text-primary">
                      {targets.length} {targets.length === 1 ? 'recomendação' : 'recomendações'}
                    </span>
                  )}
                  {g.key !== TRANSFERS && (
                    <span
                      className={cn(
                        'num whitespace-nowrap font-medium',
                        g.kind === 'reserva' ? 'text-primary' : g.total >= 0 ? 'text-positive' : 'text-destructive',
                      )}
                    >
                      {g.total >= 0 ? '+' : '−'}
                      {formatMoney(Math.abs(g.total))}
                    </span>
                  )}
                  {diminuir && profileId && <RecLine rec={diminuir} profileId={profileId} groupName={g.name} className="basis-full" />}
                </div>
                {isOpen && (
                  <div id={panelId} className="border-t">
                    <Table>
                      <TableBody>
                        {profileId &&
                          targets.map((rec) => (
                            <React.Fragment key={rec.target_key}>
                              <TableRow className="bg-muted/40 hover:bg-muted/40">
                                <TableCell colSpan={6} className="px-3 py-2.5">
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{rec.label}</span>
                                    <span className="whitespace-nowrap text-xs text-muted-foreground">{lancamentos(rec.count)}</span>
                                    <span className="num whitespace-nowrap font-medium text-destructive">−{formatMoney(rec.total)}</span>
                                  </div>
                                  <RecLine rec={rec} profileId={profileId} groupName={g.name} className="mt-2" />
                                </TableCell>
                              </TableRow>
                              {g.txs.filter((tx) => rec.txIds.includes(tx.id)).map(renderRow)}
                            </React.Fragment>
                          ))}
                        {g.txs.filter((tx) => !inTargets.has(tx.id)).map(renderRow)}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RecBadge({ action }: { action: RecAction }) {
  return (
    <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide', ACTION_STYLES[action])}>
      {ACTION_LABELS[action]}
    </span>
  );
}

/** Selo + texto + Feito/Mantenho. Quebram linha no celular. */
function RecLine({ rec, profileId, groupName, className }: { rec: Recommendation; profileId: string; groupName: string; className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = React.useState<'feito' | 'mantenho' | null>(null);

  async function decide(status: 'feito' | 'mantenho') {
    setPending(status);
    try {
      const res = await decideRecommendation({
        profile_id: profileId,
        action: rec.action,
        target_type: rec.target_type,
        target_key: rec.target_key,
        rule_id: rec.rule_id,
        category_id: rec.category_id,
        label: rec.label,
        status,
      });
      if ('error' in res) {
        toast({ variant: 'destructive', title: 'Erro', description: res.error });
        return;
      }
      toast({ title: status === 'feito' ? 'Marcado como feito' : 'Não vamos recomendar de novo' });
      router.refresh();
    } catch {
      toast({ variant: 'destructive', title: 'Erro', description: 'Não foi possível salvar. Verifique a conexão e tente de novo.' });
    } finally {
      setPending(null);
    }
  }

  // Mesmo alvo em duas categorias: o nome do grupo distingue os botões.
  const where = rec.target_type === 'estabelecimento' ? ` em ${groupName}` : '';
  const what = `${ACTION_LABELS[rec.action]} ${rec.label}${where}`;
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
      <RecBadge action={rec.action} />
      {rec.returned && (
        <span className="inline-flex rounded-full border border-destructive/30 px-2 py-0.5 text-[11px] text-destructive">
          voltou a cobrar
        </span>
      )}
      <span className="min-w-0 flex-1 basis-48 text-muted-foreground [overflow-wrap:anywhere]">{rec.text}</span>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => decide('feito')} disabled={pending !== null} aria-label={pending === 'feito' ? `Salvando: feito, ${what}` : `Feito: ${what}`}>
          {pending === 'feito' ? 'Salvando…' : 'Feito'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => decide('mantenho')}
          disabled={pending !== null}
          aria-label={`${pending === 'mantenho' ? 'Salvando: mantenho' : 'Mantenho'}: não ${ACTION_LABELS[rec.action].toLowerCase()} ${rec.label}${where}`}
        >
          {pending === 'mantenho' ? 'Salvando…' : 'Mantenho'}
        </Button>
      </div>
    </div>
  );
}

function doneText(d: DoneView): string {
  if (d.state === 'previsto') {
    return d.baseline_monthly !== null ? `previsto: ${formatMoney(d.baseline_monthly)}/mês` : 'sem histórico para comparar';
  }
  if (d.state === 'voltou') return 'voltou a cobrar';
  if (d.savings === null) return 'sem histórico para comparar';
  const saving = `economizando ${formatMoney(d.savings)}/mês`;
  if (d.state === 'aguardando' && d.refMonth) {
    return `${saving} (dados de ${monthText(d.refMonth)}) · aguardando o extrato de ${monthText(shiftMonth(d.refMonth, 1))}`;
  }
  return saving;
}

function DoneBlock({ done, totalSavings }: { done: DoneView[]; totalSavings: number }) {
  const [open, setOpen] = React.useState(false);
  return (
    <section className="rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="o-que-mudou"
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden />
          <span className="font-medium">O que você já mudou</span>
          <span className="text-xs text-muted-foreground">({done.length})</span>
        </span>
        {done.some((d) => d.savings !== null) ? (
          <span className="num whitespace-nowrap text-sm text-positive">economizando {formatMoney(totalSavings)}/mês</span>
        ) : (
          <span className="text-sm text-muted-foreground">economia aparece depois do próximo extrato</span>
        )}
      </button>
      {open && (
        <ul id="o-que-mudou" className="divide-y border-t">
          {done.map((d) => (
            <li key={`${d.action}|${d.target_type}|${d.target_key}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <RecBadge action={d.action} />
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{d.label}</span>
              <span className={cn('text-muted-foreground', d.state === 'voltou' && 'text-destructive')}>{doneText(d)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
