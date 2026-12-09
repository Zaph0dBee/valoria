'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Upload, FileText, Check, X, ArrowUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { splitDuplicates } from '@/lib/import-dedupe';
import { importTransactions, type ParsedRow } from '@/actions/imports';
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
/** transferenciaSugerida: foi a sugestão (não a pessoa) que transformou a linha em transferência. */
type Row = ReviewRow & { duplicada?: boolean; transferenciaSugerida?: boolean };

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;
const LAST_PROFILE_KEY = 'valoria-import-profile';

/**
 * Junta extratos de vários arquivos. Linha que já veio de outro arquivo (extratos que se
 * sobrepõem) entra uma vez só; compras iguais no mesmo arquivo continuam todas.
 */
export function mergeStatements(statements: ParsedRow[][]): { rows: ParsedRow[]; repeated: number } {
  const rows: ParsedRow[] = [];
  let repeated = 0;
  for (const statement of statements) {
    const { fresh, duplicates } = splitDuplicates(statement, rows);
    rows.push(...fresh);
    repeated += duplicates.length;
  }
  return { rows, repeated };
}

/**
 * Ordem da revisão: transferência sugerida no topo (aceita por engano, a linha é descartada como
 * já existente), depois as sem categoria, as resolvidas e as duplicadas por último.
 */
export function attentionRank(r: Row): number {
  if (r.duplicada) return 3;
  if (r.transferenciaSugerida) return 0;
  return (r.kind === 'transferencia' ? r.transfer_profile_id && r.transfer_reason : r.category_id) ? 2 : 1;
}

/** Transferência que a sugestão (não a pessoa) criou volta ao sinal do extrato; a próxima sugestão decide de novo. */
export function undoSuggestedTransfer(r: Row): Row {
  if (r.kind !== 'transferencia' || !r.transferenciaSugerida) return r;
  return {
    ...r,
    kind: r.direction === 'in' ? 'receita' : 'despesa',
    transfer_profile_id: null,
    transfer_reason: null,
    transferenciaSugerida: false,
  };
}

/**
 * Ordem de envio ao salvar. O servidor refaz as duplicadas pela ordem em que recebe (a 1ª linha
 * igual consome a gravada): "já existe" vai primeiro para ser ela a descartada, não a gêmea nova.
 */
export function duplicatesFirst(rows: Row[]): Row[] {
  return [...rows.filter((r) => r.duplicada), ...rows.filter((r) => !r.duplicada)];
}

export const PASTE_EXAMPLE = '05/11/2026   PIX RECEBIDO JOÃO   1.500,00\n06/11/2026   MERCADO CENTRAL   -120,50';

/** Lê texto colado do internet banking, que sem tab, ";" ou "|" vem alinhado com espaços (2+ = coluna). */
export function readPasted(text: string): { rows: ParsedRow[]; errors: string[] } {
  const table = /[\t;|]/.test(text)
    ? text
    : text.split('\n').map((line) => line.trim().replace(/ {2,}/g, '\t')).join('\n');
  const parsed = parseCSV(table);
  // As mensagens do leitor de CSV falam em "arquivo".
  return { rows: parsed.rows, errors: parsed.errors.map((err) => err.replace(/arquivo/g, 'texto colado')) };
}

/** Chave pelo conteúdo do extrato, não pelo índice: a ordem muda quando as sugestões chegam. */
function rowKeysOf(rows: Row[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const k = `${r.occurred_on}|${r.amount}|${r.description}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    return `${k}|${seen.get(k)}`;
  });
}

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
  const [rows, setRows] = React.useState<Row[]>([]);
  /** Linhas repetidas entre os arquivos (extratos que se sobrepõem), já removidas. */
  const [repeated, setRepeated] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const [pasted, setPasted] = React.useState('');
  const [suggesting, setSuggesting] = React.useState(false);
  const suggestToken = React.useRef(0);
  const [errors, setErrors] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);

  // Arquivo solto fora do card (ou durante a revisão) não abre no navegador: a revisão se perderia.
  // O card de arquivos já tratou o evento (defaultPrevented); texto arrastado segue normal.
  React.useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  /** Busca categoria sugerida e contas previstas; respostas atrasadas (linhas mudaram) são descartadas. */
  async function runSuggestions(forProfile: string, list: Row[]) {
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
      setRows((prev) => {
        if (prev.length !== list.length) return prev;
        const next: Row[] = applySuggestions(prev, res.suggestions, list).map((r, i) =>
          r.kind === 'transferencia' && prev[i].kind !== 'transferencia' ? { ...r, transferenciaSugerida: true } : r,
        );
        // Só reordena aqui, quando as sugestões chegam: nunca no meio de uma edição.
        return next.sort((a, b) => attentionRank(a) - attentionRank(b));
      });
    } catch {
      if (token === suggestToken.current) {
        toast({ variant: 'destructive', title: 'Não foi possível sugerir categorias' });
      }
    } finally {
      if (token === suggestToken.current) setSuggesting(false);
    }
  }

  /** Abre a revisão com as linhas lidas (de arquivos ou de texto colado). */
  function startReview(parsedRows: ParsedRow[], errs: string[], src: 'csv' | 'ofx', name: string, repeatedCount = 0) {
    if (parsedRows.length > MAX_IMPORT_ROWS) {
      setRows([]);
      setErrors([`O extrato tem ${parsedRows.length} lançamentos. O limite por importação é ${MAX_IMPORT_ROWS}.`]);
      return;
    }
    // Guarda o sinal original: define origem/destino se a linha virar transferência.
    const initial: Row[] = parsedRows.map((r) => ({ ...r, direction: r.kind === 'receita' ? 'in' : 'out' }));
    setRows(initial);
    setErrors(errs);
    setFilename(name);
    setSource(src);
    setRepeated(repeatedCount);
    if (initial.length === 0) return;

    toast({ title: `${lancamentos(initial.length)} reconhecido${initial.length === 1 ? '' : 's'}` });
    // Sem perfil definido (ex.: Consolidado): usa o último perfil para o qual a pessoa importou.
    let forProfile = profileId;
    if (!forProfile) {
      try {
        forProfile = window.localStorage.getItem(LAST_PROFILE_KEY) ?? '';
      } catch {
        // localStorage pode estar indisponível em alguns modos de privacidade.
      }
      if (!profiles.some((p) => p.id === forProfile)) forProfile = '';
      setProfileId(forProfile);
    }
    void runSuggestions(forProfile, initial);
  }

  async function handleFiles(files: File[]) {
    if (inputRef.current) inputRef.current.value = ''; // permite escolher o mesmo arquivo de novo
    if (files.length === 0) return;
    const statements: ParsedRow[][] = [];
    const errs: string[] = [];
    const used: string[] = [];
    let allOfx = true;
    for (const file of files) {
      if (file.size > MAX_FILE_SIZE) {
        errs.push(`${file.name}: ultrapassa 5 MB. Divida-o em arquivos menores.`);
        continue;
      }
      const text = decodeStatementText(await file.arrayBuffer());
      const isOFX = file.name.toLowerCase().endsWith('.ofx') || text.includes('<OFX>');
      const parsed = isOFX ? parseOFX(text) : parseCSV(text);
      errs.push(...parsed.errors.map((err) => `${file.name}: ${err}`));
      if (parsed.rows.length === 0) continue;
      statements.push(parsed.rows);
      used.push(file.name);
      allOfx &&= isOFX;
    }
    const merged = mergeStatements(statements);
    // O servidor guarda um só formato e um nome de até 255 caracteres.
    startReview(merged.rows, errs, allOfx ? 'ofx' : 'csv', used.join(', ').slice(0, 255), merged.repeated);
  }

  function handlePaste() {
    const parsed = readPasted(pasted);
    startReview(parsed.rows, parsed.errors, 'csv', 'Texto colado');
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

  async function saveRule(r: Row, key: string) {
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
    // Pela chave, não pelo índice: as sugestões podem ter reordenado as linhas durante o await.
    setRows((prev) => {
      const keys = rowKeysOf(prev);
      return prev.map((x, i) => (keys[i] === key ? { ...x, ruleText: undefined } : x));
    });
  }

  function handleInvert() {
    // Transferência sugerida volta a receita/despesa para inverter junto. O tipo muda: "já existe"
    // valia para o sinal antigo; a sugestão nova recalcula.
    const next: Row[] = invertSigns(rows.map(undoSuggestedTransfer)).map((r) => ({ ...r, duplicada: false }));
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
              transferenciaSugerida: false,
            }
          : r,
      ),
    );
  }

  function updateTransfer(index: number, patch: { transfer_profile_id?: string; transfer_reason?: TransferReason }) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch, transferenciaSugerida: false } : r)));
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

  // "Já existe" ainda vai ao servidor, que é quem descarta duplicadas (e conta em `skipped`);
  // por isso essas linhas não são editáveis: mudar o tipo faria a duplicada passar.
  const duplicates = rows.filter((r) => r.duplicada).length;

  async function handleSave() {
    if (rows.length === 0) return;
    if (!profileId) {
      toast({ variant: 'destructive', title: 'Escolha de quem é este extrato' });
      return;
    }
    setLoading(true);
    const res = await importTransactions({ profile_id: profileId, source, filename, rows: duplicatesFirst(rows) });
    setLoading(false);
    if (res.error) {
      toast({ variant: 'destructive', title: 'Erro no import', description: res.error });
      return;
    }
    try {
      window.localStorage.setItem(LAST_PROFILE_KEY, profileId);
    } catch {
      // Sem persistência, a próxima importação só não vem com o perfil escolhido.
    }
    const skipped = res.skipped ?? 0;
    if (res.count === 0 && skipped > 0) {
      toast({
        title: 'Nada novo para importar',
        description: `Os ${skipped} lançamentos já estavam registrados.`,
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

  const rowKeys = rowKeysOf(rows);

  return (
    <div className="space-y-4">
      {errors.length > 0 && (
        <div role="alert" className="p-3 rounded-md bg-destructive/10 text-destructive text-sm">
          {errors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <Tabs defaultValue="arquivo">
          <TabsList>
            <TabsTrigger value="arquivo">Arquivo</TabsTrigger>
            <TabsTrigger value="colar">Colar do internet banking</TabsTrigger>
          </TabsList>
          <TabsContent value="arquivo">
            <Card
              className={cn('p-6 sm:p-12 border-dashed transition-colors', dragging && 'border-primary bg-primary/5')}
              onDragOver={(e) => {
                e.preventDefault(); // sem isso o navegador abre o arquivo e sai da página
                setDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <div className="text-center">
                <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                <p className="font-medium mb-1">Arraste um ou mais arquivos aqui ou clique para escolher</p>
                <p className="text-sm text-muted-foreground mb-4">
                  Aceita CSV (extrato tabular) e OFX (Open Financial Exchange), vários de uma vez
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  multiple
                  accept=".csv,.ofx,text/csv,application/x-ofx"
                  onChange={(e) => void handleFiles(Array.from(e.target.files ?? []))}
                  className="hidden"
                />
                <Button type="button" onClick={() => inputRef.current?.click()}>
                  <FileText className="h-4 w-4" />
                  Escolher arquivos
                </Button>
              </div>
            </Card>
          </TabsContent>
          <TabsContent value="colar">
            <Card className="p-4 sm:p-6 space-y-3">
              <Label htmlFor="pasted-statement">Copie as linhas do extrato no site do banco e cole aqui</Label>
              <textarea
                id="pasted-statement"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={8}
                placeholder={'05/11/2026   PIX RECEBIDO JOÃO   1.500,00\n06/11/2026   MERCADO CENTRAL   -120,50'}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
              <Button type="button" onClick={handlePaste} disabled={!pasted.trim()}>
                Ler lançamentos
              </Button>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="font-medium break-words">{filename}</p>
                  <p className="text-xs text-muted-foreground">
                    {source.toUpperCase()} · {lancamentos(rows.length)} reconhecido{rows.length === 1 ? '' : 's'}
                    {repeated > 0 &&
                      ` · ${repeated} repetido${repeated === 1 ? ' entre os arquivos foi removido' : 's entre os arquivos foram removidos'}`}
                    {duplicates > 0 &&
                      ` · ${duplicates} já ${duplicates === 1 ? 'existe e será ignorado' : 'existem e serão ignorados'}`}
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
                      // A transferência sugerida valia para o perfil anterior.
                      const next: Row[] = rows.map(undoSuggestedTransfer).map((r) => {
                        const kind: TransactionKind = toCompany && r.kind === 'reserva' ? 'despesa' : r.kind;
                        return {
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
                          kind,
                          duplicada: false,
                          // O outro perfil não pode ser o próprio perfil do extrato (o servidor recusa).
                          transfer_profile_id:
                            kind === 'transferencia' && r.transfer_profile_id !== value ? r.transfer_profile_id : null,
                          transfer_reason: kind === 'transferencia' ? r.transfer_reason : null,
                        };
                      });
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
                <Button
                  onClick={handleSave}
                  disabled={loading || suggesting}
                  aria-describedby={duplicates > 0 ? 'import-duplicates' : undefined}
                >
                  <Check className="h-4 w-4" />
                  {loading ? 'Salvando…' : suggesting ? 'Buscando sugestões…' : `Importar ${rows.length}`}
                </Button>
                {/* Fora do botão: o nome acessível continua "Importar N". */}
                {duplicates > 0 && (
                  <span id="import-duplicates" className="text-sm text-muted-foreground">
                    ({duplicates} já {duplicates === 1 ? 'existe' : 'existem'})
                  </span>
                )}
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
                  <TableRow key={rowKeys[i]} className={cn(r.duplicada && 'opacity-60')}>
                    <TableCell className="num text-xs text-muted-foreground">
                      {formatDate(r.occurred_on, { day: '2-digit', month: '2-digit' })}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.description}
                      {r.duplicada && (
                        <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                          já existe · será ignorado
                        </span>
                      )}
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
                      <Select value={r.kind} onValueChange={(v) => updateKind(i, v as TransactionKind)} disabled={r.duplicada}>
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
                          {r.transferenciaSugerida && (
                            <span className="w-fit rounded bg-accent/25 px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                              Transferência sugerida — confira
                            </span>
                          )}
                          <Select
                            value={r.transfer_profile_id ?? ''}
                            onValueChange={(v) => updateTransfer(i, { transfer_profile_id: v })}
                            disabled={r.duplicada}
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
                            disabled={r.duplicada}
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
                        disabled={r.duplicada}
                      >
                        <SelectTrigger className="h-8 text-xs" aria-label={`Categoria: ${r.description}`}>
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
                            disabled={r.duplicada}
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
                          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => saveRule(r, rowKeys[i])}>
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
                    {/* Tirar a "já existe" faria o servidor descartar a gêmea nova no lugar dela. O title fica
                        na célula porque botão desabilitado não recebe o mouse. */}
                    <TableCell title={r.duplicada ? 'Já existe e será ignorado: não precisa remover' : 'Remover da importação'}>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeRow(i)}
                        disabled={r.duplicada}
                        aria-label={
                          r.duplicada
                            ? `${r.description} já existe e será ignorado: não precisa remover`
                            : `Remover ${r.description} da importação`
                        }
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
