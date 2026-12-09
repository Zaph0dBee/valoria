'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toaster';
import { decideRecommendation } from '@/actions/spending-actions';
import { formatMoney, formatMonthName } from '@/lib/format';
import { shiftMonth } from '@/lib/report-period';
import type { Analysis, DoneView, RecAction, Recommendation } from '@/lib/recommendations';
import { cn } from '@/lib/utils';

// Selos e textos iguais aos de /transacoes (grouped-view.tsx).
const ACTION_LABELS: Record<RecAction, string> = { substituir: 'Substituir', diminuir: 'Diminuir', cortar: 'Cortar' };
const ACTION_STYLES: Record<RecAction, string> = {
  substituir: 'border-primary/30 bg-primary/5 text-primary',
  diminuir: 'border-border bg-muted text-foreground',
  cortar: 'border-destructive/30 bg-destructive/5 text-destructive',
};

const monthText = (ym: string) => formatMonthName(Number(ym.slice(5)), Number(ym.slice(0, 4))).toLowerCase();

/** Cartão "Recomendações" do Painel: economia, até 3 pendentes e o que já mudou. */
export function RecommendationsCard({ analysis, profileId, month }: { analysis: Analysis; profileId: string; month: string }) {
  const pending = analysis.recommendations.slice(0, 3);
  return (
    <Card data-testid="recommendations-card">
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 space-y-0">
        <CardTitle>Recomendações</CardTitle>
        <span className="num whitespace-nowrap text-sm text-positive">
          economizado: {formatMoney(analysis.totalSavings)}/mês
        </span>
      </CardHeader>
      <CardContent className="space-y-4">
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma recomendação neste mês</p>
        ) : (
          <ul className="divide-y">
            {pending.map((rec) => (
              <li key={`${rec.action}|${rec.target_type}|${rec.target_key}|${rec.category_id ?? ''}`} className="py-2.5 first:pt-0">
                <RecItem rec={rec} profileId={profileId} />
              </li>
            ))}
          </ul>
        )}
        {analysis.done.length > 0 && (
          <div className="space-y-1.5 border-t pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">O que você já mudou</p>
            <ul className="space-y-1.5">
              {analysis.done.map((d) => (
                <li key={`${d.action}|${d.target_type}|${d.target_key}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <RecBadge action={d.action} />
                  <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{d.label}</span>
                  <span className={cn('text-muted-foreground', d.state === 'voltou' && 'text-destructive')}>{doneText(d)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Link href={`/transacoes?m=${month}`} className="inline-block text-sm text-primary underline-offset-4 hover:underline">
          ver todas
        </Link>
      </CardContent>
    </Card>
  );
}

function RecBadge({ action }: { action: RecAction }) {
  return (
    <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide', ACTION_STYLES[action])}>
      {ACTION_LABELS[action]}
    </span>
  );
}

/** Selo + alvo + texto + Feito/Mantenho. Quebram linha no celular. */
function RecItem({ rec, profileId }: { rec: Recommendation; profileId: string }) {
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

  const what = `${ACTION_LABELS[rec.action]} ${rec.label}`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <RecBadge action={rec.action} />
      {rec.returned && (
        <span className="inline-flex rounded-full border border-destructive/30 px-2 py-0.5 text-[11px] text-destructive">
          voltou a cobrar
        </span>
      )}
      <span className="font-medium [overflow-wrap:anywhere]">{rec.label}</span>
      <span className="min-w-0 flex-1 basis-48 text-muted-foreground [overflow-wrap:anywhere]">{rec.text}</span>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => decide('feito')} disabled={pending !== null} aria-label={`Feito: ${what}`}>
          {pending === 'feito' ? 'Salvando…' : 'Feito'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => decide('mantenho')}
          disabled={pending !== null}
          aria-label={`Mantenho: não ${ACTION_LABELS[rec.action].toLowerCase()} ${rec.label}`}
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
