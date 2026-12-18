import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Printer,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtMoney } from '@/lib/format'
import {
  TOP_GROUPS,
  accountBalanceWithChildren,
  accountHasChildren,
  accountHasTransactions,
  topGroupOf,
} from '@/lib/accounting'
import { loadCoaSettings, saveCoaSettings, type CoaSettings } from '@/lib/coaSettings'
import type { Account } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import AccountingTabs from '@/components/AccountingTabs'
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { cn } from '@/lib/utils'

interface Row {
  account: Account
  depth: number
}

const PAGE_SIZES = [50, 75, 100, 200, 300]

const DENSITY_CELL: Record<CoaSettings['density'], string> = {
  compact: 'py-1 text-sm',
  cozy: '',
  comfortable: 'py-3.5',
}

export default function ChartOfAccounts() {
  const { db, deleteAccount, deleteAccounts, updateAccount, loadDefaultAccounts } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('All')
  const [toDelete, setToDelete] = useState<Account | null>(null)
  const [settings, setSettings] = useState<CoaSettings>(loadCoaSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [page, setPage] = useState(0)

  const updateSettings = (patch: Partial<CoaSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      saveCoaSettings(next)
      return next
    })
  }

  const descCol = settings.description && settings.showDescription

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matches = (a: Account) =>
      (settings.showInactive || a.active) &&
      (!q ||
        a.name.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        (a.number ?? '').toLowerCase().includes(q)) &&
      (groupFilter === 'All' || topGroupOf(a.type) === groupFilter)

    const parents = db.accounts
      .filter((a) => !a.parentId && matches(a))
      .sort((a, b) => a.name.localeCompare(b.name))

    const out: Row[] = []
    for (const p of parents) {
      out.push({ account: p, depth: 0 })
      const children = db.accounts
        .filter((a) => a.parentId === p.id && matches(a))
        .sort((a, b) => a.name.localeCompare(b.name))
      for (const c of children) out.push({ account: c, depth: 1 })
    }
    // orphans (parent deleted or filtered out) still show at top level
    const shown = new Set(out.map((r) => r.account.id))
    for (const a of db.accounts) {
      if (!shown.has(a.id) && matches(a)) out.push({ account: a, depth: a.parentId ? 1 : 0 })
    }
    return out
  }, [db.accounts, search, groupFilter, settings.showInactive])

  // pagination
  const totalPages = Math.max(1, Math.ceil(rows.length / settings.pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(safePage * settings.pageSize, (safePage + 1) * settings.pageSize)
  const rangeStart = rows.length === 0 ? 0 : safePage * settings.pageSize + 1
  const rangeEnd = Math.min(rows.length, (safePage + 1) * settings.pageSize)

  useEffect(() => {
    setPage(0)
  }, [search, groupFilter, settings.pageSize, settings.showInactive])

  // selection helpers
  const pageIds = pageRows.map((r) => r.account.id)
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id))
  const toggleAll = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of pageIds) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }
  const toggleOne = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const selectedAccounts = db.accounts.filter((a) => selected.has(a.id))
  const anyActiveSelected = selectedAccounts.some((a) => a.active)
  const anyInactiveSelected = selectedAccounts.some((a) => !a.active)

  const setSelectedActive = (active: boolean) => {
    let n = 0
    for (const a of selectedAccounts) {
      if (a.active !== active) {
        updateAccount(a.id, { active })
        n++
      }
    }
    toast.success(`${n} account${n === 1 ? '' : 's'} marked ${active ? 'active' : 'inactive'}`)
    setSelected(new Set())
  }

  const runBulkDelete = () => {
    const { deleted, skipped } = deleteAccounts([...selected])
    if (deleted > 0) toast.success(`${deleted} account${deleted > 1 ? 's' : ''} deleted`)
    if (skipped.length > 0) {
      toast.warning(
        `Skipped ${skipped.length} (transactions or sub-accounts): ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''}`,
      )
    }
    setSelected(new Set())
    setBulkConfirm(false)
  }

  // export helpers — export the filtered list (all pages)
  const exportRows = () =>
    rows.map(({ account: a, depth }) => ({
      number: settings.accountNumbers ? (a.number ?? '') : undefined,
      // jsPDF standard fonts can't draw ↳ — use » in PDF, keep ↳ for CSV/Excel
      name: `${depth > 0 ? '  ↳ ' : ''}${a.name}${a.active ? '' : ' (inactive)'}`,
      type: a.type,
      detailType: a.detailType,
      description: a.description ?? '',
      group: a.group,
      balance: accountBalanceWithChildren(a, db.accounts, db.journal),
    }))

  const exportCsv = () => {
    const data = exportRows()
    const cols = [
      ...(settings.accountNumbers ? ['Number'] : []),
      'Name',
      'Account type',
      ...(settings.showDetailType ? ['Detail type'] : []),
      ...(descCol ? ['Description'] : []),
      ...(settings.showGroup ? ['Account Group'] : []),
      ...(settings.showBalance ? ['Balance'] : []),
    ]
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const lines = [
      cols.map(esc).join(','),
      ...data.map((r) =>
        [
          ...(settings.accountNumbers ? [r.number ?? ''] : []),
          r.name,
          r.type,
          ...(settings.showDetailType ? [r.detailType] : []),
          ...(descCol ? [r.description] : []),
          ...(settings.showGroup ? [r.group] : []),
          ...(settings.showBalance ? [r.balance.toFixed(2)] : []),
        ]
          .map(esc)
          .join(','),
      ),
    ]
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `chart-of-accounts-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Excel (CSV) file downloaded')
  }

  const exportPdf = () => {
    const data = exportRows()
    const head = [
      ...(settings.accountNumbers ? ['No.'] : []),
      'Name',
      'Account type',
      ...(settings.showDetailType ? ['Detail type'] : []),
      ...(descCol ? ['Description'] : []),
      ...(settings.showGroup ? ['Account Group'] : []),
      ...(settings.showBalance ? ['Balance (TZS)'] : []),
    ]
    const body = data.map((r) => [
      ...(settings.accountNumbers ? [r.number ?? ''] : []),
      r.name.replace('↳', '»'), // ↳ is not in the PDF font
      r.type,
      ...(settings.showDetailType ? [r.detailType] : []),
      ...(descCol ? [r.description] : []),
      ...(settings.showGroup ? [r.group] : []),
      ...(settings.showBalance ? [fmtMoney(r.balance)] : []),
    ])
    const doc = new jsPDF({ orientation: 'landscape' })
    doc.setFontSize(14)
    doc.text('Kikundi — Chart of Accounts', 14, 14)
    doc.setFontSize(9)
    doc.text(`Exported ${new Date().toLocaleString()} · ${data.length} accounts`, 14, 20)
    autoTable(doc, {
      head: [head],
      body,
      startY: 24,
      styles: { fontSize: 8, cellPadding: 1.6 },
      headStyles: { fillColor: [15, 82, 65] },
      alternateRowStyles: settings.alternateRows ? { fillColor: [243, 246, 245] } : undefined,
    })
    doc.save(`chart-of-accounts-${new Date().toISOString().slice(0, 10)}.pdf`)
    toast.success('PDF file downloaded')
  }

  const colSpan =
    3 + // checkbox + name + type
    (settings.accountNumbers ? 1 : 0) +
    (settings.showDetailType ? 1 : 0) +
    (descCol ? 1 : 0) +
    (settings.showGroup ? 1 : 0) +
    (settings.showBalance ? 1 : 0) +
    1 // action

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Chart of accounts"
        description="All ledger accounts used for double-entry bookkeeping and financial reports."
        action={
          full ? (
            <Button onClick={() => navigate('/accounts/new')} className="print:hidden">
              <Plus className="size-4" /> New account
            </Button>
          ) : undefined
        }
      />

      {db.accounts.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-6" />}
          title="No accounts yet"
          hint="Start with a ready-made chart of accounts for a savings group, or create your own accounts one by one."
          action={
            full ? (
              <div className="flex flex-wrap justify-center gap-3">
                <Button onClick={loadDefaultAccounts}>Load default accounts</Button>
                <Button variant="outline" onClick={() => navigate('/accounts/new')}>
                  <Plus className="size-4" /> New account
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* toolbar — top-left icon buttons like QuickBooks */}
          <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Export" title="Export">
                  <Download className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={exportCsv}>Export to Excel (.csv)</DropdownMenuItem>
                <DropdownMenuItem onClick={exportPdf}>Export to PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              size="icon"
              aria-label="Print"
              title="Print"
              onClick={() => window.print()}
            >
              <Printer className="size-4" />
            </Button>

            <Button
              variant="outline"
              size="icon"
              aria-label="Customise"
              title="Customise"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 className="size-4" />
            </Button>

            {full && selected.size > 0 && (
              <>
                <Button variant="destructive" size="sm" onClick={() => setBulkConfirm(true)}>
                  <Trash2 className="size-4" /> Delete ({selected.size})
                </Button>
                {anyActiveSelected && (
                  <Button variant="outline" size="sm" onClick={() => setSelectedActive(false)}>
                    <EyeOff className="size-4" /> Make inactive
                  </Button>
                )}
                {anyInactiveSelected && (
                  <Button variant="outline" size="sm" onClick={() => setSelectedActive(true)}>
                    <CheckCircle2 className="size-4" /> Make active
                  </Button>
                )}
              </>
            )}

            <div className="relative ml-auto w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name, number or type…"
                className="pl-9"
              />
            </div>
            <Select value={groupFilter} onValueChange={setGroupFilter}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All</SelectItem>
                {TOP_GROUPS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 print:hidden">
                    {full && (
                      <Checkbox
                        checked={allPageSelected}
                        onCheckedChange={(v) => toggleAll(v === true)}
                        aria-label="Select all accounts on this page"
                      />
                    )}
                  </TableHead>
                  {settings.accountNumbers && <TableHead className="w-24">No.</TableHead>}
                  <TableHead>Name</TableHead>
                  <TableHead>Account type</TableHead>
                  {settings.showDetailType && (
                    <TableHead className="max-md:hidden">Detail type</TableHead>
                  )}
                  {descCol && <TableHead className="max-lg:hidden">Description</TableHead>}
                  {settings.showGroup && (
                    <TableHead className="max-lg:hidden">Account Group</TableHead>
                  )}
                  {settings.showBalance && <TableHead className="text-right">Balance</TableHead>}
                  <TableHead className="text-right print:hidden">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">
                      No accounts match your filter
                    </TableCell>
                  </TableRow>
                )}
                {pageRows.map(({ account: a, depth }, idx) => {
                  const locked =
                    accountHasTransactions(a.id, db.journal) ||
                    accountHasChildren(a.id, db.accounts)
                  const cell = DENSITY_CELL[settings.density]
                  return (
                    <TableRow
                      key={a.id}
                      className={cn(
                        !a.active && 'opacity-55',
                        settings.alternateRows && idx % 2 === 1 && 'bg-secondary/50',
                      )}
                    >
                      <TableCell className={cn('print:hidden', cell)}>
                        {full && (
                          <Checkbox
                            checked={selected.has(a.id)}
                            onCheckedChange={(v) => toggleOne(a.id, v === true)}
                            aria-label={`Select ${a.name}`}
                          />
                        )}
                      </TableCell>
                      {settings.accountNumbers && (
                        <TableCell className={cn('nums text-muted-foreground', cell)}>
                          {a.number ?? '—'}
                        </TableCell>
                      )}
                      <TableCell className={cn('font-medium', cell)}>
                        <span className={cn('flex items-center gap-1.5', depth > 0 && 'pl-6')}>
                          {depth > 0 && (
                            <span className="text-muted-foreground" aria-hidden>
                              ↳
                            </span>
                          )}
                          {a.name}
                          {!a.active && (
                            <Badge variant="secondary" className="ml-1">
                              Inactive
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className={cell}>{a.type}</TableCell>
                      {settings.showDetailType && (
                        <TableCell className={cn('max-md:hidden', cell)}>{a.detailType}</TableCell>
                      )}
                      {descCol && (
                        <TableCell
                          className={cn('max-lg:hidden max-w-56 truncate text-muted-foreground', cell)}
                          title={a.description ?? ''}
                        >
                          {a.description || '—'}
                        </TableCell>
                      )}
                      {settings.showGroup && (
                        <TableCell className={cn('max-lg:hidden', cell)}>{a.group}</TableCell>
                      )}
                      {settings.showBalance && (
                        <TableCell className={cn('nums text-right font-semibold', cell)}>
                          {fmtMoney(accountBalanceWithChildren(a, db.accounts, db.journal))}
                        </TableCell>
                      )}
                      <TableCell className={cn('text-right print:hidden', cell)}>
                        <div className="flex justify-end gap-1">
                          {full && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => navigate(`/accounts/${a.id}/edit`)}
                              aria-label={`Edit ${a.name}`}
                            >
                              <Pencil className="size-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => navigate(`/accounts/${a.id}`)}
                            aria-label={`View ${a.name}`}
                          >
                            <Eye className="size-4" />
                          </Button>
                          {full && !locked && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setToDelete(a)}
                              aria-label={`Delete ${a.name}`}
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {/* pagination footer */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground print:hidden">
            <p>
              Showing {rangeStart}–{rangeEnd} of {rows.length} accounts · parent balances include
              their sub-accounts · accounts with transactions or sub-accounts cannot be deleted
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
              >
                <ChevronLeft className="size-4" /> Previous
              </Button>
              <span className="min-w-20 text-center tabular-nums">
                {safePage + 1} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage(safePage + 1)}
              >
                Next <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </>
      )}

      {/* customise drawer */}
      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent className="overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Customise</SheetTitle>
            <SheetDescription>
              Change how the chart of accounts looks. Saved automatically on this device.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-6 px-4 pb-6">
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Rows</h3>
              <div className="space-y-2">
                <Label>Page size</Label>
                <Select
                  value={String(settings.pageSize)}
                  onValueChange={(v) => updateSettings({ pageSize: Number(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n} rows
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Row density</Label>
                <Select
                  value={settings.density}
                  onValueChange={(v) => updateSettings({ density: v as CoaSettings['density'] })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="compact">Compact</SelectItem>
                    <SelectItem value="cozy">Cozy</SelectItem>
                    <SelectItem value="comfortable">Comfortable</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </section>

            <Separator />

            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Columns</h3>
              {(
                [
                  ['showDetailType', 'Detail type'],
                  ['showGroup', 'Account Group'],
                  ['showBalance', 'Balance'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center gap-2.5">
                  <Checkbox
                    id={`col-${key}`}
                    checked={settings[key]}
                    onCheckedChange={(v) => updateSettings({ [key]: v === true })}
                  />
                  <Label htmlFor={`col-${key}`} className="cursor-pointer font-normal">
                    {label}
                  </Label>
                </div>
              ))}
              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="col-showDescription"
                  checked={settings.showDescription}
                  disabled={!settings.description}
                  onCheckedChange={(v) => updateSettings({ showDescription: v === true })}
                />
                <Label
                  htmlFor="col-showDescription"
                  className={cn('cursor-pointer font-normal', !settings.description && 'opacity-50')}
                >
                  Description
                </Label>
              </div>
              {!settings.description && (
                <p className="text-xs text-muted-foreground">
                  Turn on the description feature below to enable this column.
                </p>
              )}
            </section>

            <Separator />

            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Features</h3>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="f-numbers" className="cursor-pointer font-normal">
                  Turn on account numbers
                </Label>
                <Switch
                  id="f-numbers"
                  checked={settings.accountNumbers}
                  onCheckedChange={(v) => updateSettings({ accountNumbers: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="f-desc" className="cursor-pointer font-normal">
                  Turn on description
                </Label>
                <Switch
                  id="f-desc"
                  checked={settings.description}
                  onCheckedChange={(v) => updateSettings({ description: v })}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Account numbers add a number box when creating accounts. Description adds a
                description box on the form and an optional column here.
              </p>
            </section>

            <Separator />

            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Preferences</h3>
              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="p-alt"
                  checked={settings.alternateRows}
                  onCheckedChange={(v) => updateSettings({ alternateRows: v === true })}
                />
                <Label htmlFor="p-alt" className="cursor-pointer font-normal">
                  Alternate row colour
                </Label>
              </div>
              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="p-inactive"
                  checked={settings.showInactive}
                  onCheckedChange={(v) => updateSettings({ showInactive: v === true })}
                />
                <Label htmlFor="p-inactive" className="cursor-pointer font-normal">
                  Show inactive accounts
                </Label>
              </div>
            </section>
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name}?`}
        description="The account will be removed from the chart of accounts. This cannot be undone."
        onConfirm={() => {
          if (toDelete) {
            const err = deleteAccount(toDelete.id)
            if (err) toast.error(err)
            else toast.success('Account deleted')
          }
          setToDelete(null)
        }}
      />

      <ConfirmDialog
        open={bulkConfirm}
        onOpenChange={setBulkConfirm}
        title={`Delete ${selected.size} selected account${selected.size > 1 ? 's' : ''}?`}
        description="Accounts that have transactions or sub-accounts will be skipped automatically. This cannot be undone."
        onConfirm={runBulkDelete}
      />
    </div>
  )
}
