import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Copy, Eye, NotebookPen, Pencil, Plus, Repeat, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, uid } from '@/lib/format'
import { entryTotal } from '@/lib/accounting'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import type { JournalEntry, RecurringTemplate } from '@/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Card, CardContent } from '@/components/ui/card'
import AccountingTabs from '@/components/AccountingTabs'
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'

function scheduleSummary(t: RecurringTemplate): string {
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[t.interval]
  const every = t.every === 1 ? `Every ${unit}` : `Every ${t.every} ${unit}s`
  const end = t.endType === 'date' && t.endDate ? ` · ends ${fmtDate(t.endDate)}` : ''
  return `${every} from ${fmtDate(t.startDate)}${end}`
}

export default function Journal() {
  const { db, deleteJournalEntry, addJournalEntry, deleteRecurringTemplate } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const navigate = useNavigate()
  const [viewing, setViewing] = useState<JournalEntry | null>(null)
  const [toDelete, setToDelete] = useState<JournalEntry | null>(null)
  const [templateToDelete, setTemplateToDelete] = useState<RecurringTemplate | null>(null)

  // only entries typed in via "New Journal Entry" are listed — entries the system
  // posts automatically (shares, loans, repayments, expenses, recurring, receipts)
  // stay in the ledger for reports but are hidden here
  const entries = useMemo(
    () =>
      db.journal
        .filter((e) => e.source === 'manual' && !e.refKind)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [db.journal],
  )

  const accountName = (id: string) => db.accounts.find((a) => a.id === id)?.name ?? 'Unknown'

  const duplicate = (e: JournalEntry) => {
    addJournalEntry({
      date: e.date,
      reference: e.reference ? `${e.reference}-COPY` : '',
      memo: e.memo,
      source: 'manual',
      lines: e.lines.map((l) => ({
        id: uid(),
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        name: l.name,
        description: l.description,
      })),
    })
    toast.success(`Duplicated as ${e.reference ? `${e.reference}-COPY` : 'a new entry'}`)
  }

  const hasNames = viewing?.lines.some((l) => l.name) ?? false
  const hasDescs = viewing?.lines.some((l) => l.description) ?? false

  // ---- export / print ----
  const listHead = ['Date', 'Reference', 'Description', 'Type', 'Lines', 'Amount (TZS)']
  const listRows = () =>
    entries.map((e) => [
      fmtDate(e.date),
      e.reference || '—',
      e.memo || '—',
      e.lines.length > 2 ? 'Compound' : 'Simple',
      e.lines.length,
      entryTotal(e),
    ])

  const exportListCsv = () =>
    downloadCsv(`journal-entries-${dateSlug()}.csv`, listHead, listRows())

  const exportListPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — General Journal`,
      'Journal entries entered manually',
      `journal-entries-${dateSlug()}.pdf`,
      listHead,
      listRows().map((r) => ({ cells: r })),
    )

  const entryHeadRows = (e: JournalEntry) => {
    const withNames = e.lines.some((l) => l.name)
    const withDescs = e.lines.some((l) => l.description)
    const head = ['Account', ...(withDescs ? ['Description'] : []), ...(withNames ? ['Name'] : []), 'Debit (TZS)', 'Credit (TZS)']
    const lineRows: (string | number)[][] = e.lines.map((l) => [
      accountName(l.accountId),
      ...(withDescs ? [l.description || '—'] : []),
      ...(withNames ? [l.name || '—'] : []),
      l.debit > 0 ? l.debit : '',
      l.credit > 0 ? l.credit : '',
    ])
    return { head, lineRows, withNames, withDescs }
  }

  const exportEntryCsv = (e: JournalEntry) => {
    const { head, lineRows } = entryHeadRows(e)
    downloadCsv(`journal-${e.reference || e.id}-${dateSlug()}.csv`, head, lineRows)
  }

  const exportEntryPdf = (e: JournalEntry) => {
    const { head, lineRows, withNames, withDescs } = entryHeadRows(e)
    const rows = [
      ...lineRows.map((cells) => ({ cells })),
      {
        cells: ['Total', ...(withDescs ? [''] : []), ...(withNames ? [''] : []), entryTotal(e), entryTotal(e)],
        bold: true,
        shaded: true,
      },
    ]
    downloadPdf(
      `${db.settings.general.orgName} — Journal Entry ${e.reference || ''}`,
      `${fmtDate(e.date)}${e.memo ? ` · ${e.memo}` : ''}`,
      `journal-${e.reference || e.id}-${dateSlug()}.pdf`,
      head,
      rows,
    )
  }

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="General Journal Entries"
        description="Post simple (2 lines) or compound (3+ lines) journal entries — debits must always equal credits. Entries posted automatically by the system (loans, shares, payments, expenses) are hidden — see the reports for the full ledger."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportListCsv} onPdf={exportListPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={() => navigate('/journal/new')} disabled={db.accounts.length === 0}>
                <Plus className="size-4" /> New Journal Entry
              </Button>
            )}
          </div>
        }
      />

      {db.accounts.length === 0 ? (
        <EmptyState
          icon={<NotebookPen className="size-6" />}
          title="Create accounts first"
          hint="Journal entries are posted to ledger accounts. Go to Chart of Accounts and load the default accounts first."
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<NotebookPen className="size-6" />}
          title="No journal entries yet"
          hint="Post your first journal entry. Use 2 lines for a simple entry, or add more lines for a compound entry."
          action={
            full ? (
              <Button onClick={() => navigate('/journal/new')}>
                <Plus className="size-4" /> New Journal Entry
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="max-md:hidden">Description</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right max-md:hidden">Lines</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{fmtDate(e.date)}</TableCell>
                  <TableCell className="font-medium">{e.reference || '—'}</TableCell>
                  <TableCell className="max-md:hidden">{e.memo || '—'}</TableCell>
                  <TableCell>
                    <span className="flex gap-1">
                      <Badge variant={e.lines.length > 2 ? 'default' : 'secondary'}>
                        {e.lines.length > 2 ? 'Compound' : 'Simple'}
                      </Badge>
                      {e.source === 'recurring' && (
                        <Badge variant="outline" className="gap-1">
                          <Repeat className="size-3" /> Recurring
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-right max-md:hidden">{e.lines.length}</TableCell>
                  <TableCell className="nums text-right font-semibold">
                    {fmtMoney(entryTotal(e))}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {full && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => navigate(`/journal/${e.id}/edit`)}
                          aria-label={`Edit ${e.reference || 'entry'}`}
                        >
                          <Pencil className="size-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setViewing(e)}
                        aria-label="View entry"
                      >
                        <Eye className="size-4" />
                      </Button>
                      {full && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => duplicate(e)}
                            aria-label="Duplicate entry"
                          >
                            <Copy className="size-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setToDelete(e)}
                            aria-label="Delete entry"
                          >
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Recurring templates */}
      {db.recurring.length > 0 && (
        <Card className="mt-6">
          <CardContent className="pt-6">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <Repeat className="size-4" /> Recurring templates
            </h2>
            <div className="divide-y">
              {db.recurring.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {scheduleSummary(t)} · next on {fmtDate(t.nextDue)} · {t.reference || 'no ref'}
                    </p>
                  </div>
                  <span className="nums text-sm font-semibold">
                    {fmtMoney(t.lines.reduce((s, l) => s + l.debit, 0))}
                  </span>
                  {full && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setTemplateToDelete(t)}
                      aria-label={`Delete template ${t.name}`}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* View entry lines */}
      <Dialog open={viewing !== null} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {viewing?.reference || 'Journal Entry'} — {viewing ? fmtDate(viewing.date) : ''}
            </DialogTitle>
          </DialogHeader>
          {viewing?.memo && (
            <p className="text-sm text-muted-foreground">{viewing.memo}</p>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                {hasDescs && <TableHead>Description</TableHead>}
                {hasNames && <TableHead>Name</TableHead>}
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {viewing?.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{accountName(l.accountId)}</TableCell>
                  {hasDescs && <TableCell>{l.description || '—'}</TableCell>}
                  {hasNames && <TableCell>{l.name || '—'}</TableCell>}
                  <TableCell className="nums text-right">
                    {l.debit > 0 ? fmtMoney(l.debit) : '—'}
                  </TableCell>
                  <TableCell className="nums text-right">
                    {l.credit > 0 ? fmtMoney(l.credit) : '—'}
                  </TableCell>
                </TableRow>
              ))}
              {viewing && (
                <TableRow className="font-bold">
                  <TableCell>Total</TableCell>
                  {hasDescs && <TableCell />}
                  {hasNames && <TableCell />}
                  <TableCell className="nums text-right">{fmtMoney(entryTotal(viewing))}</TableCell>
                  <TableCell className="nums text-right">{fmtMoney(entryTotal(viewing))}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {viewing && (
            <div className="flex justify-end gap-2 pt-2">
              <ExportMenu
                onExcel={() => exportEntryCsv(viewing)}
                onPdf={() => exportEntryPdf(viewing)}
                onPrint={() => window.print()}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.reference || 'this entry'}?`}
        description="The journal entry will be removed and account balances will be recalculated. This cannot be undone."
        onConfirm={() => {
          if (toDelete) {
            deleteJournalEntry(toDelete.id)
            toast.success('Journal entry deleted')
          }
          setToDelete(null)
        }}
      />

      <ConfirmDialog
        open={templateToDelete !== null}
        onOpenChange={(o) => !o && setTemplateToDelete(null)}
        title={`Delete template "${templateToDelete?.name}"?`}
        description="Future scheduled entries will stop. Entries already posted stay in the journal."
        onConfirm={() => {
          if (templateToDelete) {
            deleteRecurringTemplate(templateToDelete.id)
            toast.success('Recurring template deleted')
          }
          setTemplateToDelete(null)
        }}
      />
    </div>
  )
}
