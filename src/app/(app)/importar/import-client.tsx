'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Upload, FileText, Check, X, ArrowUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/toaster';
import { parseCSV } from '@/lib/csv-parser';
import { parseOFX } from '@/lib/ofx-parser';
import { decodeStatementText } from '@/lib/decode-text';
import { importTransactions } from '@/actions/imports';
import { suggestImport } from '@/actions/suggestions';
import { createCategoryRule } from '@/actions/category-rules';
import { applySuggestions, applyToSame, invertSigns, looksLikeCardBill, type ReviewRow } from '@/lib/import-review';
import { formatDate, formatMoney, lancamentos } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProfileKind, TransactionKind } from '@/types/database';
import { profileLabel } from '@/lib/profile-selection';
import { TRANSFER_REASON_LABELS } from '@/lib/transfers';
import type { TransferReason } from '@/types/database';

type Cat = { id: string; profile_id: string; name: string; kind: TransactionKind; color: string };
type ProfileOption = { id: string; kind: ProfileKind; name: string; color: string };
type Sub = { id: string; category_id: string; name: string };

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;

export function ImportClient({
  categories,
  subcategories,
  profiles,
  defaultProfileId,
  showProfileField,
}: {
  categories: Cat[];
  subcategories: Sub[];
  profiles: ProfileOption[];
  /** Vazio no Consolidado: a pessoa precisa escolher. */
  defaultProfileId: string;
  showProfileField: boolean;
}) {
  const [profileId, setProfileId] = React.useState(defaultProfileId);
  const isCompany = profiles.find((p) => p.id === profileId)?.kind === 'pj';
  const profileCategories = categories.filter((c) => c.profile_id === profileId);
  const router = useRouter();
  const { toast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [filename, setFilename] = React.useState<string>('');
  const [source, setSource] = React.useState<'csv' | 'ofx'>('csv');
  const [rows, setRows] = React.useState<ReviewRow[]>([]);
  const [suggesting, setSuggesting] = React.useState(false);
  const suggestToken = React.useRef(0);
  const [errors, setErrors] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);

  /** Busca categoria sugerida e contas previstas; respostas atrasadas (linhas mudaram) são descartadas. */
  async function runSuggestions(forProfile: string, list: ReviewRow[]) {
    if (!forProfile || list.length === 0) return;
    const token = ++suggestToken.current;
    setSuggesting(true);
    try {
      const res = await suggestImport({
        profile_id: forProfile,
        rows: list.map(({ occurred_on, amount, kind, description }) => ({ occurred_on, amount, kind, description })),
      });
      if (token !== suggestToken.current) return;
      if ('error' in res) {
        toast({ variant: 'destructive', title: 'Não foi possível sugerir categorias', description: res.error });
        return;
      }
      setRows((prev) => (prev.length === list.length ? applySuggestions(prev, res.suggestions, list) : prev));
    } catch {
      if (token === suggestToken.current) {
        toast({ variant: 'destructive', title: 'Não foi possível sugerir categorias' });
      }
    } finally {
      if (token === suggestToken.current) setSuggesting(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      setRows([]);
      setErrors(['O arquivo ultrapassa 5 MB. Divida-o em arquivos menores.']);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setFilename(file.name);
    const text = decodeStatementText(await file.arrayBuffer());
    const isOFX = file.name.toLowerCase().endsWith('.ofx') || text.includes('<OFX>');
    const src = isOFX ? 'ofx' : 'csv';
    setSource(src);
    const parsed = isOFX ? parseOFX(text) : parseCSV(text);
    if (parsed.rows.length > MAX_IMPORT_ROWS) {
      setRows([]);
      setErrors([`O arquivo contém ${parsed.rows.length} lançamentos. O limite por importação é ${MAX_IMPORT_ROWS}.`]);
      return;
    }
    // Guarda o sinal original: define origem/destino se a linha virar transferência.
    const initial: ReviewRow[] = parsed.rows.map((r) => ({ ...r, direction: r.kind === 'receita' ? 'in' : 'out' }));
    setRows(initial);
    setErrors(parsed.errors);

    if (parsed.rows.length > 0) {
      toast({ title: `${lancamentos(parsed.rows.length)} reconhecido${parsed.rows.length === 1 ? '' : 's'}` });
      void runSuggestions(profileId, initial);
    }
  }

  function updateCategory(index: number, category_id: string | null) {
    setRows((prev) => applyToSame(prev, index, category_id));
  }

  function updateSubcategory(index: number, subcategory_id: string | null) {
    setRows((prev) => applyToSame(prev, index, prev[index].category_id ?? null, subcategory_id));
  }

  function updateRow(index: number, patch: Partial<ReviewRow>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  async function saveRule(index: number) {
    const r = rows[index];
    if (!r.category_id || !r.ruleText) return;
    const res = await createCategoryRule({
      profile_id: profileId,
      text: r.ruleText,
      category_id: r.category_id,
      subcategory_id: r.subcategory_id ?? null,
    });
    if ('error' in res) {
      toast({ variant: 'destructive', title: 'Erro ao criar regra', description: res.error });
      return;
    }
    toast({ title: 'Regra criada', description: `"${res.pattern}" vai usar essa categoria nos próximos arquivos.` });
    updateRow(index, { ruleText: undefined });
  }

  function handleInvert() {
    const next = invertSigns(rows);
    setRows(next);
    void runSuggestions(profileId, next);
  }

  function updateKind(index: number, kind: TransactionKind) {
    setRows((prev) =>
      prev.map((r, i) =>
        i === index
          ? {
              ...r,
              kind,
              category_id: null,
              subcategory_id: null,
              touched: false,
              origem: null,
              ruleText: undefined,
              recurring_rule_id: null,
              recurring_occurrence_date: null,
              conta: null,
              contaDismissed: false,
              transfer_profile_id: kind === 'transferencia' ? r.transfer_profile_id ?? null : null,
              transfer_reason: kind === 'transferencia' ? r.transfer_reason ?? null : null,
            }
          : r,
      ),
    );
  }

  function updateTransfer(index: number, patch: { transfer_profile_id?: string; transfer_reason?: TransferReason }) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  const otherProfiles = profiles.filter((p) => p.id !== profileId);

  function removeRow(index: number) {
    const inFlight = suggesting;
    suggestToken.current++; // índices mudam: descarta sugestão em andamento
    setSuggesting(false);
    const next = rows.filter((_, i) => i !== index);
    setRows(next);
    if (inFlight) void runSuggestions(profileId, next); // só refaz se havia pedido em andamento; as sugestões já aplicadas continuam valendo
  }

  async function handleSave() {
    if (rows.length === 0) return;
    if (!profileId) {
      toast({ variant: 'destructive', title: 'Escolha de quem é este extrato' });
      return;
    }
    setLoading(true);
    const res = await importTransactions({ profile_id: profileId, source, filename, rows });
    setLoading(false);
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro no import', description: res.error });
      return;
    }
    const skipped = res.skipped ?? 0;
    if (res.count === 0 && skipped > 0) {
      toast({
        title: 'Nada novo para importar',
        description: `Os ${skipped} lançamentos deste arquivo já estavam registrados.`,
      });
    } else {
      toast({
        title: `${lancamentos(res.count ?? 0)} importado${res.count === 1 ? '' : 's'}`,
        description: skipped > 0 ? `${skipped} já existiam e foram ignorados.` : undefined,
      });
    }
    setRows([]);
    setFilename('');
    if (inputRef.current) inputRef.current.value = '';
    router.push('/dashboard');
  }

  function reset() {
    setRows([]);
    setFilename('');
    setErrors([]);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <Card className="p-12 border-dashed">
          <div className="text-center">
            <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="font-medium mb-1">Arraste um arquivo aqui ou clique para escolher</p>
            <p className="text-sm text-muted-foreground mb-4">Aceita CSV (extrato tabular) e OFX (Open Financial Exchange)</p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.ofx,text/csv,application/x-ofx"
              onChange={handleFile}
              className="hidden"
              id="file-input"
            />
            <Button asChild>
              <label htmlFor="file-input" className="cursor-pointer">
                <FileText className="h-4 w-4" />
                Escolher arquivo
              </label>
            </Button>

            {errors.length > 0 && (
              <div className="mt-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm">
                {errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            )}
          </div>
        </Card>
      ) : (
        <>
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FileText className="h-5 w-5 text-muted-foreground" />
                <div>
                  <p className="font-medium">{filename}</p>
                  <p className="text-xs text-muted-foreground">
                    {source.toUpperCase()} · {lancamentos(rows.length)} reconhecido{rows.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {showProfileField && (
                  <Select
                    value={profileId}
                    onValueChange={(value) => {
                      setProfileId(value);
                      const toCompany = profiles.find((p) => p.id === value)?.kind === 'pj';
                      const next: ReviewRow[] = rows.map((r) => ({
                        ...r,
                        category_id: null,
                        subcategory_id: null,
                        touched: false,
                        origem: null,
                        ruleText: undefined,
                        recurring_rule_id: null,
                        recurring_occurrence_date: null,
                        conta: null,
                        contaDismissed: false,
                        kind: toCompany && r.kind === 'reserva' ? 'despesa' : r.kind,
                      }));
                      setRows(next);
                      void runSuggestions(value, next);
                    }}
                  >
                    <SelectTrigger aria-label="De quem é este extrato?" className="h-9 w-48 text-sm">
                      <SelectValue placeholder="De quem é este extrato?" />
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
                )}
                <Button variant="ghost" onClick={reset}>
                  Cancelar
                </Button>
                <Button onClick={handleSave} disabled={loading}>
                  <Check className="h-4 w-4" />
                  {loading ? 'Salvando…' : `Importar ${rows.length}`}
                </Button>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {looksLikeCardBill(rows) && (
              <p className="text-sm text-muted-foreground" role="status">
                Quase tudo veio como receita. Se for fatura de cartão, as compras estão com o sinal trocado:
              </p>
            )}
            <Button variant="outline" size="sm" onClick={handleInvert} disabled={suggesting}>
              <ArrowUpDown className="h-4 w-4" />
              Inverter sinais
            </Button>
          </div>

          <div className="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[90px]">Data</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead className="w-[120px]">Tipo</TableHead>
                  <TableHead className="w-[200px]">Categoria</TableHead>
                  <TableHead className="text-right w-[120px]">Valor</TableHead>
                  <TableHead className="w-[40px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="num text-xs text-muted-foreground">
                      {formatDate(r.occurred_on, { day: '2-digit', month: '2-digit' })}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.description}
                      {r.conta && (
                        <label className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={!!r.recurring_rule_id}
                            onChange={(e) =>
                              updateRow(i, {
                                recurring_rule_id: e.target.checked ? r.conta!.rule_id : null,
                                recurring_occurrence_date: e.target.checked ? r.conta!.occurrence_date : null,
                                contaDismissed: !e.target.checked,
                              })
                            }
                          />
                          Conta: {r.conta.name} ({formatDate(r.conta.occurrence_date, { day: '2-digit', month: '2-digit' })})
                        </label>
                      )}
                    </TableCell>
                    <TableCell>
                      <Select value={r.kind} onValueChange={(v) => updateKind(i, v as TransactionKind)}>
                        <SelectTrigger className="h-8 text-xs" aria-label={`Tipo: ${r.description}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="receita">Receita</SelectItem>
                          <SelectItem value="despesa">Despesa</SelectItem>
                          {!isCompany && <SelectItem value="reserva">Aporte</SelectItem>}
                          {showProfileField && otherProfiles.length > 0 && (
                            <SelectItem value="transferencia">Transferência</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      {r.kind === 'transferencia' ? (
                        <div className="flex flex-col gap-1">
                          <Select
                            value={r.transfer_profile_id ?? ''}
                            onValueChange={(v) => updateTransfer(i, { transfer_profile_id: v })}
                          >
                            <SelectTrigger className="h-8 text-xs" aria-label={`Outro perfil: ${r.description}`}>
                              <SelectValue placeholder={r.direction === 'in' ? 'Veio de…' : 'Foi para…'} />
                            </SelectTrigger>
                            <SelectContent>
                              {otherProfiles.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {profileLabel(p)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select
                            value={r.transfer_reason ?? ''}
                            onValueChange={(v) => updateTransfer(i, { transfer_reason: v as TransferReason })}
                          >
                            <SelectTrigger className="h-8 text-xs" aria-label={`Motivo: ${r.description}`}>
                              <SelectValue placeholder="Motivo" />
                            </SelectTrigger>
                            <SelectContent>
                              {(Object.keys(TRANSFER_REASON_LABELS) as TransferReason[]).map((reason) => (
                                <SelectItem key={reason} value={reason}>
                                  {reason === 'outro' ? 'Outro' : TRANSFER_REASON_LABELS[reason]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : (
                      <div className="flex flex-col gap-1">
                      <Select
                        value={r.category_id ?? ''}
                        onValueChange={(v) => updateCategory(i, v || null)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="—" />
                        </SelectTrigger>
                        <SelectContent>
                          {profileCategories
                            .filter((c) => c.kind === r.kind)
                            .map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      {(() => {
                        const subs = subcategories.filter((s) => s.category_id === r.category_id);
                        if (!r.category_id || subs.length === 0) return null;
                        return (
                          <Select
                            value={r.subcategory_id ?? 'none'}
                            onValueChange={(v) => updateSubcategory(i, v === 'none' ? null : v)}
                          >
                            <SelectTrigger className="h-7 text-xs" aria-label={`Subcategoria: ${r.description}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Sem subcategoria</SelectItem>
                              {subs.map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                  {s.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        );
                      })()}
                      {r.origem && !r.touched && (
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          {r.origem === 'regra' ? 'regra' : 'histórico'}
                        </span>
                      )}
                      {r.touched && r.category_id && r.ruleText !== undefined && (
                        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                          <span>
                            Sempre usar {profileCategories.find((c) => c.id === r.category_id)?.name}
                            {r.subcategory_id && ` › ${subcategories.find((s) => s.id === r.subcategory_id)?.name ?? ''}`} para descrições com
                          </span>
                          <input
                            value={r.ruleText}
                            onChange={(e) => updateRow(i, { ruleText: e.target.value })}
                            aria-label={`Trecho da regra: ${r.description}`}
                            className="h-6 w-32 rounded border bg-background px-1"
                          />
                          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => saveRule(i)}>
                            Criar regra
                          </Button>
                        </div>
                      )}
                      </div>
                      )}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'text-right num font-medium text-sm',
                        r.kind === 'receita' && 'text-positive',
                        r.kind === 'despesa' && 'text-destructive',
                        r.kind === 'reserva' && 'text-primary',
                        r.kind === 'transferencia' && (r.direction === 'in' ? 'text-positive' : 'text-destructive'),
                      )}
                    >
                      {r.kind === 'transferencia'
                        ? r.direction === 'in' ? '+' : '−'
                        : r.kind === 'despesa' || r.kind === 'reserva' ? '−' : '+'}
                      {formatMoney(r.amount)}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeRow(i)}
                        aria-label={`Remover ${r.description} da importação`}
                        title="Remover da importação"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
