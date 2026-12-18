import { useMemo, useState } from 'react'
import { Eye, Pencil, PieChart, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import type { ShareTransaction } from '@/types'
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
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'

export default function Shares() {
  const { db, addShares, updateShareTx, deleteShareTx } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<ShareTransaction | null>(null)
  const [viewing, setViewing] = useState<ShareTransaction | null>(null)
  const [memberId, setMemberId] = useState('')
  const [shares, setShares] = useState('1')
  const [price, setPrice] = useState('10000')
  const [depositAccountId, setDepositAccountId] = useState('')
  const cashAccounts = db.accounts.filter(
    (a) => a.type === 'Cash and cash equivalents' && a.active,
  )
  const [date, setDate] = useState(todayISO())
  const [toDelete, setToDelete] = useState<ShareTransaction | null>(null)

  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'

  const summary = useMemo(() => {
    const totalShares = db.shares.reduce((s, t) => s + t.shares, 0)
    const capital = db.shares.reduce((s, t) => s + t.shares * t.pricePerShare, 0)
    return { totalShares, capital }
  }, [db.shares])

  const sorted = useMemo(
    () => [...db.shares].sort((a, b) => b.date.localeCompare(a.date)),
    [db.shares],
  )

  const openNew = () => {
    setEditing(null)
    setMemberId('')
    setShares('1')
    setPrice('10000')
    setDepositAccountId('')
    setDate(todayISO())
    setOpen(true)
  }

  const openEdit = (t: ShareTransaction) => {
    setEditing(t)
    setMemberId(t.memberId)
    setShares(String(t.shares))
    setPrice(String(t.pricePerShare))
    setDepositAccountId(t.depositAccountId ?? '')
    setDate(t.date)
    setOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const nShares = Number(shares)
    const nPrice = Number(price)
    if (!memberId) return toast.error('Choose a member')
    if (!Number.isFinite(nShares) || nShares <= 0) return toast.error('Shares must be a positive number')
    if (!Number.isFinite(nPrice) || nPrice <= 0) return toast.error('Price per share must be positive')
    if (!date) return toast.error('Choose a date')
    if (editing) {
      updateShareTx(editing.id, { memberId, date, shares: nShares, pricePerShare: nPrice, depositAccountId: depositAccountId || undefined })
      toast.success(`Share purchase updated for ${memberName(memberId)}`)
    } else {
      addShares({ memberId, date, shares: nShares, pricePerShare: nPrice, depositAccountId: depositAccountId || undefined })
      toast.success(`${nShares} shares recorded for ${memberName(memberId)}`)
    }
    setOpen(false)
    setEditing(null)
    setMemberId('')
    setShares('1')
  }

  // ---- export ----
  const exportHead = ['Date', 'Member', 'Shares', 'Price / share', 'Amount (TZS)']
  const exportRows = () =>
    sorted.map((t) => [fmtDate(t.date), memberName(t.memberId), t.shares, t.pricePerShare, t.shares * t.pricePerShare])
  const exportCsv = () => downloadCsv(`share-purchases-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Share Purchases`,
      `${sorted.length} transactions`,
      `share-purchases-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  return (
    <div>
      <PageHeader
        title="Shares"
        description="Record share purchases by members and track share capital."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openNew} disabled={db.members.length === 0}>
                <Plus className="size-4" /> Record purchase
              </Button>
            )}
          </div>
        }
      />

      {db.members.length === 0 ? (
        <EmptyState
          icon={<PieChart className="size-6" />}
          title="Add members first"
          hint="Shares are bought by members, so register at least one member before recording a purchase."
        />
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total shares issued</p>
                <p className="nums mt-1 text-2xl font-extrabold">{summary.totalShares}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total share capital</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(summary.capital)}</p>
              </CardContent>
            </Card>
          </div>

          {sorted.length === 0 ? (
            <EmptyState
              icon={<PieChart className="size-6" />}
              title="No share purchases yet"
              hint="Record the first share purchase to start building share capital."
              action={
                <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openNew}>
                <Plus className="size-4" /> Record purchase
              </Button>
            )}
          </div>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-right">Shares</TableHead>
                    <TableHead className="text-right max-md:hidden">Price / share</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sorted.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>{fmtDate(t.date)}</TableCell>
                      <TableCell className="font-medium">{memberName(t.memberId)}</TableCell>
                      <TableCell className="nums text-right">{t.shares}</TableCell>
                      <TableCell className="nums text-right max-md:hidden">
                        {fmtMoney(t.pricePerShare)}
                      </TableCell>
                      <TableCell className="nums text-right font-semibold">
                        {fmtMoney(t.shares * t.pricePerShare)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {full && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEdit(t)}
                              aria-label={`Edit ${memberName(t.memberId)} share purchase`}
                            >
                              <Pencil className="size-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setViewing(t)}
                            aria-label="View transaction"
                          >
                            <Eye className="size-4" />
                          </Button>
                          {full && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setToDelete(t)}
                              aria-label="Delete transaction"
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit share purchase' : 'Record share purchase'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Member *</Label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a member" />
                </SelectTrigger>
                <SelectContent>
                  {db.members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="s-shares">Number of shares *</Label>
                <Input
                  id="s-shares"
                  type="number"
                  min="1"
                  value={shares}
                  onChange={(e) => setShares(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="s-price">Price per share (TZS) *</Label>
                <Input
                  id="s-price"
                  type="number"
                  min="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Deposit account (bank / cash) *</Label>
              <Select value={depositAccountId} onValueChange={setDepositAccountId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="e.g. Cash on Hand, Bank Account" />
                </SelectTrigger>
                <SelectContent>
                  {cashAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="s-date">Date *</Label>
              <Input id="s-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="rounded-lg bg-secondary px-3 py-2.5 text-sm">
              Total:{' '}
              <span className="nums font-bold">
                {fmtMoney((Number(shares) || 0) * (Number(price) || 0))}
              </span>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? 'Save changes' : 'Record purchase'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View transaction details */}
      <Dialog open={viewing !== null} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Share purchase — {viewing ? memberName(viewing.memberId) : ''}
            </DialogTitle>
          </DialogHeader>
          <Table>
            <TableBody>
              <TableRow>
                <TableCell className="text-muted-foreground">Date</TableCell>
                <TableCell className="text-right font-medium">
                  {viewing ? fmtDate(viewing.date) : ''}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Member</TableCell>
                <TableCell className="text-right font-medium">
                  {viewing ? memberName(viewing.memberId) : ''}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Shares</TableCell>
                <TableCell className="nums text-right font-medium">
                  {viewing ? viewing.shares : ''}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Price per share</TableCell>
                <TableCell className="nums text-right font-medium">
                  {viewing ? fmtMoney(viewing.pricePerShare) : ''}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Total amount</TableCell>
                <TableCell className="nums text-right font-bold">
                  {viewing ? fmtMoney(viewing.shares * viewing.pricePerShare) : ''}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Deposit account</TableCell>
                <TableCell className="text-right font-medium">
                  {viewing
                    ? (db.accounts.find((a) => a.id === viewing.depositAccountId)?.name ??
                      'Cash on Hand')
                    : ''}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this share record?"
        description={`${toDelete ? `${toDelete.shares} shares for ${memberName(toDelete.memberId)}` : ''} will be removed. This cannot be undone.`}
        onConfirm={() => {
          if (toDelete) {
            deleteShareTx(toDelete.id)
            toast.success('Share record deleted')
          }
          setToDelete(null)
        }}
      />
    </div>
  )
}
