'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toaster';
import { decideRecommendation } from '@/actions/spending-actions';
import { formatMoney, formatMonthName } from '@/lib/format';
import { shiftMonth } from '@/lib/report-period';
import type { DoneView, RecAction, Recommendation } from '@/lib/recommendations';
import { cn } from '@/lib/utils';

// Selos, textos e botões das recomendações, usados em /transacoes e no Painel.
export const ACTION_LABELS: Record<RecAction, string> = { substituir: 'Substituir', diminuir: 'Diminuir', cortar: 'Cortar' };
const ACTION_STYLES: Record<RecAction, string> = {
  substituir: 'border-primary/30 bg-primary/5 text-primary',
  diminuir: 'border-border bg-muted text-foreground',
  cortar: 'border-destructive/30 bg-destructive/5 text-destructive',
};

const monthText = (ym: string) => formatMonthName(Number(ym.slice(5)), Number(ym.slice(0, 4))).toLowerCase();

export function RecBadge({ action }: { action: RecAction }) {
  return (
    <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide', ACTION_STYLES[action])}>
      {ACTION_LABELS[action]}
    </span>
  );
}

/**
 * Selo + texto + Feito/Mantenho. Quebram linha no celular.
 * `groupName`: categoria do alvo; mesmo alvo em duas categorias, o nome distingue os botões.
 * `showLabel`: mostra o nome do alvo antes do texto (fora da linha-resumo de /transacoes).
 */
export function RecLine({ rec, profileId, groupName, showLabel, className }: {
  rec: Recommendation; profileId: string; groupName: string; showLabel?: boolean; className?: string;
}) {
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

  const where = rec.target_type === 'estabelecimento' ? ` em ${groupName}` : '';
  const what = `${ACTION_LABELS[rec.action]} ${rec.label}${where}`;
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-sm', className)}>
      <RecBadge action={rec.action} />
      {rec.returned && (
        <span className="inline-flex rounded-full border border-destructive/30 px-2 py-0.5 text-[11px] text-destructive">
          {rec.action === 'diminuir' ? 'voltou a subir' : 'voltou a cobrar'}
        </span>
      )}
      {showLabel && <span className="font-medium [overflow-wrap:anywhere]">{rec.label}</span>}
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
    if (d.baseline_monthly === null) return 'sem histórico para comparar';
    // Mês seguinte à decisão, no fuso de São Paulo.
    const decided = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(d.decided_at)).slice(0, 7);
    return `a partir de ${monthText(shiftMonth(decided, 1))}: previsto ${formatMoney(d.baseline_monthly)}/mês`;
  }
  if (d.state === 'voltou') return d.action === 'diminuir' ? 'voltou a subir' : 'voltou a cobrar';
  if (d.savings === null) return 'sem histórico para comparar';
  const saving = `economizando ${formatMoney(d.savings)}/mês`;
  if (d.state === 'aguardando' && d.refMonth) {
    return `${saving} (dados de ${monthText(d.refMonth)}) · aguardando o extrato de ${monthText(shiftMonth(d.refMonth, 1))}`;
  }
  return saving;
}

/** Total economizado; sem nenhum número ainda, avisa quando aparece (em vez de R$ 0,00). */
export function SavingsText({ done, totalSavings }: { done: DoneView[]; totalSavings: number }) {
  return done.some((d) => d.savings !== null) ? (
    <span className="num whitespace-nowrap text-sm text-positive">economizando {formatMoney(totalSavings)}/mês</span>
  ) : (
    <span className="text-sm text-muted-foreground">economia aparece depois do próximo extrato</span>
  );
}

/** Uma decisão "feito": selo, alvo e economia (ou estado). */
export function DoneItem({ d, className }: { d: DoneView; className?: string }) {
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}>
      <RecBadge action={d.action} />
      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{d.label}</span>
      <span className={cn('text-muted-foreground', d.state === 'voltou' && 'text-destructive')}>{doneText(d)}</span>
    </li>
  );
}

export const doneKey = (d: DoneView) => `${d.action}|${d.target_type}|${d.target_key}|${d.category_id ?? ''}`;
