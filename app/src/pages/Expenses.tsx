import { useMemo, useState } from 'react'
import { Eye, Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO, uid } from '@/lib/format'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import type { JournalEntry } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import { ContactCombobox } from '@/components/ContactCombobox'

export default function Expenses() {
  const { db, addJournalEntry, updateJournalEntry, deleteJournalEntry } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const [viewing, setViewing] = useState<JournalEntry | null>(null)
  const [payee, setPayee] = useState('')
  const [expenseAccountId, setExpenseAccountId] = useState('')
  const [paidFromId, setPaidFromId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [memo, setMemo] = useState('')
  const [toDelete, setToDelete] = useState<JournalEntry | null>(null)

  // filters
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  const expenseAccounts = db.accounts.filter(
    (a) =>
      a.active &&
      (a.type === 'Expenses' || a.type === 'Cost of sales' || a.type === 'Other expense'),
  )
  const bankAccounts = db.accounts.filter(
    (a) => a.active && (a.type === 'Cash and cash equivalents' || a.type === 'Credit card'),
  )

  const accountName = (id: string) => db.accounts.find((a) => a.id === id)?.name ?? 'Unknown'

  const expenses = useMemo(
    () =>
      db.journal
        .filter((e) => e.source === 'expense')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [db.journal],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return expenses.filter((e) => {
      if (fromDate && e.date < fromDate) return false
      if (toDate && e.date > toDate) return false
      if (!q) return true
      const payeeName = e.lines.find((l) => l.name)?.name ?? ''
      const accountsText = e.lines.map((l) => accountName(l.accountId)).join(' ')
      return (
        e.memo.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q) ||
        payeeName.toLowerCase().includes(q) ||
        accountsText.toLowerCase().includes(q)
      )
    })
  }, [expenses, search, fromDate, toDate, db.accounts])

  const monthTotal = useMemo(() => {
    const month = todayISO().slice(0, 7)
    return expenses
      .filter((e) => e.date.startsWith(month))
      .reduce((s, e) => s + e.lines.reduce((t, l) => t + l.debit, 0), 0)
  }, [expenses])

  const filteredTotal = filtered.reduce((s, e) => s + e.lines.reduce((t, l) => t + l.debit, 0), 0)

  const expenseLine = (e: JournalEntry) => e.lines.find((l) => l.debit > 0)
  const paymentLine = (e: JournalEntry) => e.lines.find((l) => l.credit > 0)
  const payeeOf = (e: JournalEntry) => e.lines.find((l) => l.name)?.name ?? ''

  // ---- add / edit ----
  const openAdd = () => {
    setEditing(null)
    setPayee('')
    setExpenseAccountId('')
    setPaidFromId('')
    setAmount('')
    setMemo('')
    setDate(todayISO())
    setOpen(true)
  }

  const openEdit = (e: JournalEntry) => {
    setEditing(e)
    setPayee(payeeOf(e))
    setExpenseAccountId(expenseLine(e)?.accountId ?? '')
    setPaidFromId(paymentLine(e)?.accountId ?? '')
    setAmount(String(expenseLine(e)?.debit ?? ''))
    setMemo(e.memo)
    setDate(e.date)
    setOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const a = Number(amount)
    if (!expenseAccountId) return toast.error('Choose the expense account')
    if (!paidFromId) return toast.error('Choose the account you paid from')
    if (!Number.isFinite(a) || a <= 0) return toast.error('Amount must be positive')
    if (!date) return toast.error('Choose a date')
    const name = payee.trim() || undefined
    const lines = [
      { id: uid(), accountId: expenseAccountId, debit: a, credit: 0, name },
      { id: uid(), accountId: paidFromId, debit: 0, credit: a, name },
    ]
    if (editing) {
      updateJournalEntry(editing.id, {
        date,
        memo: memo.trim() || `Expense — ${payee.trim() || accountName(expenseAccountId)}`,
        lines,
      })
      toast.success(`Expense ${editing.reference} updated`)
    } else {
      addJournalEntry({
        date,
        reference: `EXP-${String(expenses.length + 1).padStart(3, '0')}`,
        memo: memo.trim() || `Expense — ${payee.trim() || accountName(expenseAccountId)}`,
        source: 'expense',
        lines,
      })
      toast.success(`Expense of ${fmtMoney(a)} recorded`)
    }
    setOpen(false)
    setEditing(null)
  }

  // ---- export / print ----
  const exportRows = () =>
    filtered.map((e) => [
      fmtDate(e.date),
      e.reference,
      payeeOf(e),
      accountName(expenseLine(e)?.accountId ?? ''),
      accountName(paymentLine(e)?.accountId ?? ''),
      e.memo,
      expenseLine(e)?.debit ?? 0,
    ])
  const exportHead = ['Date', 'Reference', 'Supplier/Payee', 'Expense Account', 'Paid From', 'Memo', 'Amount (TZS)']

  const filterLabel = `${fromDate || 'start'} to ${toDate || 'today'}${search ? ` · "${search}"` : ''}`

  const exportCsv = () =>
    downloadCsv(`expenses-${dateSlug()}.csv`, exportHead, exportRows())

  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Expenses`,
      filterLabel,
      `expenses-${dateSlug()}.pdf`,
      exportHead,
      [
        ...exportRows().map((r) => ({ cells: r })),
        { cells: ['', '', '', '', '', 'Total', filteredTotal], bold: true, shaded: true },
      ],
    )

  // ---- single-expense export (view dialog) ----
  const oneRow = (e: JournalEntry) => [
    fmtDate(e.date),
    e.reference,
    payeeOf(e),
    accountName(expenseLine(e)?.accountId ?? ''),
    accountName(paymentLine(e)?.accountId ?? ''),
    e.memo,
    expenseLine(e)?.debit ?? 0,
  ]
  const exportOneCsv = (e: JournalEntry) =>
    downloadCsv(`expense-${e.reference}.csv`, exportHead, [oneRow(e)])
  const exportOnePdf = (e: JournalEntry) =>
    downloadPdf(
      `${db.settings.general.orgName} — Expense ${e.reference}`,
      fmtDate(e.date),
      `expense-${e.reference}.pdf`,
      exportHead,
      [{ cells: oneRow(e) }],
    )

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Expenses"
        description="Record expenses — each one posts a double-entry transaction (debit expense, credit bank/cash)."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button
                onClick={openAdd}
                disabled={expenseAccounts.length === 0 || bankAccounts.length === 0}
              >
                <Plus className="size-4" /> Record expense
              </Button>
            )}
          </div>
        }
      />

      {db.accounts.length === 0 ? (
        <EmptyState
          icon={<Receipt className="size-6" />}
          title="Create accounts first"
          hint="Expenses are posted to ledger accounts. Go to Chart of Accounts and load the default accounts first."
        />
      ) : expenses.length === 0 ? (
        <EmptyState
          icon={<Receipt className="size-6" />}
          title="No expenses recorded"
          hint="Record your first expense — it will automatically create a balanced journal entry."
          action={
            full ? (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Record expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Expenses this month</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(monthTotal)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">
                  {search || fromDate || toDate ? 'Filtered total' : 'Total expenses (all time)'}
                </p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(filteredTotal)}</p>
              </CardContent>
            </Card>
          </div>

          {/* Filters */}
          <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
            <div className="space-y-1">
              <Label htmlFor="f-from" className="text-xs">From</Label>
              <Input id="f-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-40" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="f-to" className="text-xs">To</Label>
              <Input id="f-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-40" />
            </div>
            <div className="min-w-52 flex-1 space-y-1">
              <Label htmlFor="f-search" className="text-xs">Search</Label>
              <Input
                id="f-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Supplier, memo, account or reference…"
              />
            </div>
            <Button variant="secondary" aria-label="Search">
              <Search className="size-4" /> Search
            </Button>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Supplier / Payee</TableHead>
                  <TableHead>Expense Account</TableHead>
                  <TableHead className="max-md:hidden">Paid From</TableHead>
                  <TableHead className="max-lg:hidden">Memo</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                      No expenses match the current filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell>{fmtDate(e.date)}</TableCell>
                      <TableCell className="font-medium">{e.reference}</TableCell>
                      <TableCell>{payeeOf(e) || '—'}</TableCell>
                      <TableCell>{accountName(expenseLine(e)?.accountId ?? '')}</TableCell>
                      <TableCell className="max-md:hidden">
                        {accountName(paymentLine(e)?.accountId ?? '')}
                      </TableCell>
                      <TableCell className="max-lg:hidden max-w-48 truncate">{e.memo}</TableCell>
                      <TableCell className="nums text-right font-semibold">
                        {fmtMoney(expenseLine(e)?.debit ?? 0)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {full && (
                            <Button variant="ghost" size="icon" onClick={() => openEdit(e)} aria-label="Edit expense">
                              <Pencil className="size-4" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" onClick={() => setViewing(e)} aria-label="View expense">
                            <Eye className="size-4" />
                          </Button>
                          {full && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setToDelete(e)}
                              aria-label="Delete expense"
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* Add / edit expense */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit expense ${editing.reference}` : 'Record expense'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="form-lg space-y-4">
            <div className="space-y-2">
              <Label>Supplier / Payee (paid to)</Label>
              <ContactCombobox
                kind="supplier"
                value={payee}
                onChange={setPayee}
                placeholder="Search or create supplier…"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Expense account *</Label>
                <Select value={expenseAccountId} onValueChange={setExpenseAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="e.g. Office Rent" />
                  </SelectTrigger>
                  <SelectContent>
                    {expenseAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Paid from *</Label>
                <Select value={paidFromId} onValueChange={setPaidFromId}>
                  <SelectTrigger>
                    <SelectValue placeholder="e.g. Cash on Hand" />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="x-amount">Amount (TZS) *</Label>
                <Input
                  id="x-amount"
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="x-date">Date *</Label>
                <Input
                  id="x-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="x-memo">Memo</Label>
              <Input
                id="x-memo"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Optional note"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? 'Save changes' : 'Save expense'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View expense */}
      <Dialog open={viewing !== null} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {viewing?.reference} — {viewing ? fmtDate(viewing.date) : ''}
            </DialogTitle>
          </DialogHeader>
          {viewing && (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Supplier / Payee</dt>
                <dd className="font-medium">{payeeOf(viewing) || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Expense account</dt>
                <dd className="font-medium">{accountName(expenseLine(viewing)?.accountId ?? '')}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Paid from</dt>
                <dd className="font-medium">{accountName(paymentLine(viewing)?.accountId ?? '')}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Amount</dt>
                <dd className="nums font-bold">{fmtMoney(expenseLine(viewing)?.debit ?? 0)}</dd>
              </div>
              <div className="flex justify-between gap-6">
                <dt className="text-muted-foreground">Memo</dt>
                <dd className="font-medium text-right">{viewing.memo || '—'}</dd>
              </div>
            </dl>
          )}
          <DialogFooter>
            {viewing && (
              <ExportMenu
                onExcel={() => exportOneCsv(viewing)}
                onPdf={() => exportOnePdf(viewing)}
                onPrint={() => window.print()}
              />
            )}
            <Button variant="outline" onClick={() => setViewing(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete expense ${toDelete?.reference}?`}
        description="The expense and its journal entry will be removed. This cannot be undone."
        onConfirm={() => {
          if (toDelete) {
            deleteJournalEntry(toDelete.id)
            toast.success('Expense deleted')
          }
          setToDelete(null)
        }}
      />
    </div>
  )
}
