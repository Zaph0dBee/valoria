'use client';

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { DoneItem, doneKey, RecLine, SavingsText } from '@/components/recommendations/rec-ui';
import { formatMoney, lancamentos } from '@/lib/format';
import { groupTransactions, recommendationsForGroup, TRANSFERS } from '@/lib/group-transactions';
import type { Analysis, DoneView } from '@/lib/recommendations';
import { cn } from '@/lib/utils';

type GroupTx = {
  id: string;
  kind: string;
  amount: number;
  category_id: string | null;
  categories: { name: string; color: string } | null;
};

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
        <SavingsText done={done} totalSavings={totalSavings} />
      </button>
      {open && (
        <ul id="o-que-mudou" className="divide-y border-t">
          {done.map((d) => (
            <DoneItem key={doneKey(d)} d={d} className="px-3 py-2" />
          ))}
        </ul>
      )}
    </section>
  );
}
