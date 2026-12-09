'use client';

import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DoneItem, doneKey, RecLine, SavingsText } from '@/components/recommendations/rec-ui';
import type { Analysis } from '@/lib/recommendations';

/** Cartão "Recomendações" do Painel: economia, até 3 pendentes e o que já mudou. */
export function RecommendationsCard({ analysis, profileId, month, categoryNames }: {
  analysis: Analysis;
  profileId: string;
  month: string;
  /** Nome das categorias do mês, para os botões dizerem "… em <categoria>" como em /transacoes. */
  categoryNames: Record<string, string>;
}) {
  const pending = analysis.recommendations.slice(0, 3);
  return (
    <Card data-testid="recommendations-card">
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 space-y-0">
        <CardTitle>Recomendações</CardTitle>
        {analysis.done.length > 0 && <SavingsText done={analysis.done} totalSavings={analysis.totalSavings} />}
      </CardHeader>
      <CardContent className="space-y-4">
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma recomendação neste mês</p>
        ) : (
          <ul className="divide-y">
            {pending.map((rec) => (
              <li key={`${rec.action}|${rec.target_type}|${rec.target_key}|${rec.category_id ?? ''}`} className="py-2.5 first:pt-0">
                <RecLine
                  rec={rec}
                  profileId={profileId}
                  groupName={rec.category_id ? (categoryNames[rec.category_id] ?? 'categoria') : 'Sem categoria'}
                  showLabel
                />
              </li>
            ))}
          </ul>
        )}
        {analysis.done.length > 0 && (
          <div className="space-y-1.5 border-t pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">O que você já mudou</p>
            <ul className="space-y-1.5">
              {analysis.done.map((d) => (
                <DoneItem key={doneKey(d)} d={d} />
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
