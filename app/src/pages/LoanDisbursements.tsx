import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Eye, HandCoins, Landmark, Pencil, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { loanTotalDue } from '@/lib/loan'
import type { Loan } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NumInput } from '@/components/ui/num-input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'

export default function LoanDisbursements() {
  const { db, disburseLoan, updateDisbursedLoan, deleteDisbursedLoan } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const navigate = useNavigate()
  const [target, setTarget] = useState<Loan | null>(null)
  const [date, setDate] = useState(todayISO())
  const [payAccountId, setPayAccountId] = useState('')
  const [description, setDescription] = useState('')
  const [perPage, setPerPage] = useState(10)
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [applied, setApplied] = useState({ search: '', from: '', to: '' })
  const [editTarget, setEditTarget] = useState<Loan | null>(null)
  const [editPurpose, setEditPurpose] = useState('')
  const [editPrincipal, setEditPrincipal] = useState(0)
  const [editRate, setEditRate] = useState(0)
  const [editTerm, setEditTerm] = useState(0)
  const [editDate, setEditDate] = useState('')
  const [delTarget, setDelTarget] = useState<Loan | null>(null)
  const cashAccounts = db.accounts.filter(
    (a) => a.type === 'Cash and cash equivalents' && a.active,
  )

  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'

  const awaiting = db.loans.filter((l) => l.approval === 'approved' && !l.disbursedAt)
  const disbursed = useMemo(
    () =>
      db.loans
        .filter((l) => l.disbursedAt)
        .filter((l) => {
          if (applied.from && l.disbursedAt! < applied.from) return false
          if (applied.to && l.disbursedAt! > applied.to) return false
          if (applied.search) {
            const q = applied.search.toLowerCase()
            const hay = `${memberName(l.memberId)} ${l.purpose || 'General loan'}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
        .sort((a, b) => (b.disbursedAt ?? '').localeCompare(a.disbursedAt ?? '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.loans, db.members, applied],
  )
  const visible = disbursed.slice(0, perPage)

  const confirm = (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    if (!date) return toast.error('Choose a disbursement date')
    disburseLoan(target.id, date, payAccountId || undefined, description.trim() || undefined)
    toast.success(`${fmtMoney(target.principal)} disbursed to ${memberName(target.memberId)}`)
    setTarget(null)
  }

  const openEdit = (l: Loan) => {
    setEditTarget(l)
    setEditPurpose(l.purpose)
    setEditPrincipal(l.principal)
    setEditRate(l.monthlyRate)
    setEditTerm(l.termMonths)
    setEditDate(l.disbursedAt ?? todayISO())
  }

  const confirmEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTarget) return
    if (editPrincipal <= 0) return toast.error('Principal must be greater than zero')
    if (editTerm <= 0) return toast.error('Term must be at least 1 month')
    if (!editDate) return toast.error('Choose a disbursement date')
    updateDisbursedLoan(editTarget.id, {
      purpose: editPurpose.trim(),
      principal: editPrincipal,
      monthlyRate: editRate,
      termMonths: editTerm,
      disbursedAt: editDate,
    })
    toast.success('Loan updated — the posted journal entries were adjusted')
    setEditTarget(null)
  }

  return (
    <div>
      <PageHeader
        title="Loan Disbursements"
        description="Pay out approved loans to members, and see the history of all disbursed funds."
      />

      {/* Awaiting disbursement */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Awaiting disbursement ({awaiting.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {awaiting.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No approved loans waiting to be disbursed.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Purpose</TableHead>
                  <TableHead>Approved</TableHead>
                  <TableHead className="text-right">Principal</TableHead>
                  <TableHead className="text-right">Total due</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {awaiting.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{memberName(l.memberId)}</TableCell>
                    <TableCell>{l.purpose || 'General loan'}</TableCell>
                    <TableCell>{fmtDate(l.issuedAt)}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(l.principal)}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(loanTotalDue(l))}</TableCell>
                    <TableCell className="text-right">
                      {full && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setTarget(l)
                            setDate(todayISO())
                            setPayAccountId('')
                            setDescription('')
                          }}
                        >
                          <HandCoins className="size-4" /> Disburse
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Disbursed history */}
      {db.loans.filter((l) => l.disbursedAt).length === 0 ? (
        <EmptyState
          icon={<Landmark className="size-6" />}
          title="Nothing disbursed yet"
          hint="Disbursed loans will appear here with their payout dates."
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="text-base">Disbursed loans ({disbursed.length})</CardTitle>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              Show
              <Select value={String(perPage)} onValueChange={(v) => setPerPage(Number(v))}>
                <SelectTrigger className="h-8 w-20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 20, 50, 100].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* filters */}
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label className="text-xs">From</Label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">To</Label>
                <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
              <div className="min-w-52 flex-1 space-y-1">
                <Label className="text-xs">Search</Label>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Member or purpose…"
                />
              </div>
              <Button
                variant="secondary"
                onClick={() => setApplied({ search: search.trim(), from: fromDate, to: toDate })}
              >
                <Search className="size-4" /> Search
              </Button>
            </div>
            {disbursed.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                No disbursed loans match these filters.
              </p>
            ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Purpose</TableHead>
                  <TableHead>Disbursed on</TableHead>
                  <TableHead className="text-right">Principal</TableHead>
                  <TableHead className="text-right">Total due</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{memberName(l.memberId)}</TableCell>
                    <TableCell>{l.purpose || 'General loan'}</TableCell>
                    <TableCell>{fmtDate(l.disbursedAt!)}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(l.principal)}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(loanTotalDue(l))}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20">
                        disbursed
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="View loan"
                          aria-label="View loan"
                          onClick={() => navigate(`/manager/applications/${l.id}`)}
                        >
                          <Eye className="size-4" />
                        </Button>
                        {full && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Edit loan"
                              aria-label="Edit loan"
                              onClick={() => openEdit(l)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Delete loan"
                              aria-label="Delete loan"
                              className="text-destructive hover:text-destructive"
                              onClick={() => setDelTarget(l)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Disburse dialog */}
      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disburse loan — {target ? memberName(target.memberId) : ''}</DialogTitle>
          </DialogHeader>
          <form onSubmit={confirm} className="space-y-4">
            {target && (
              <p className="text-sm text-muted-foreground">
                Amount to pay out:{' '}
                <span className="nums font-bold text-foreground">{fmtMoney(target.principal)}</span>
              </p>
            )}
            <div className="space-y-2">
              <Label>Pay from account (bank / cash)</Label>
              <Select value={payAccountId} onValueChange={setPayAccountId}>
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
              <Label htmlFor="d-desc">Description</Label>
              <Input
                id="d-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note for this disbursement"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="d-date">Disbursement date *</Label>
              <Input id="d-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Confirm disbursement</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit disbursed loan dialog */}
      <Dialog open={editTarget !== null} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Edit loan — {editTarget ? memberName(editTarget.memberId) : ''}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={confirmEdit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="e-purpose">Purpose</Label>
              <Input
                id="e-purpose"
                value={editPurpose}
                onChange={(e) => setEditPurpose(e.target.value)}
                placeholder="e.g. Boda boda purchase"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Principal (TZS) *</Label>
                <NumInput min="0" step="any" value={editPrincipal} onValue={setEditPrincipal} />
              </div>
              <div className="space-y-2">
                <Label>Interest rate (% / month) *</Label>
                <NumInput min="0" step="any" value={editRate} onValue={setEditRate} />
              </div>
              <div className="space-y-2">
                <Label>Term (months) *</Label>
                <NumInput min="1" step="1" value={editTerm} onValue={(n) => setEditTerm(Math.round(n))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="e-date">Disbursed on *</Label>
                <Input
                  id="e-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              The posted disbursement and interest journal entries are adjusted automatically to
              match these values.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Save changes</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete disbursed loan */}
      <ConfirmDialog
        open={delTarget !== null}
        onOpenChange={(o) => !o && setDelTarget(null)}
        title={`Delete loan "${delTarget?.purpose || 'General loan'}"?`}
        description="The loan, its repayments, its added liabilities and all of its journal entries (disbursement, interest, payments) will be removed. This cannot be undone."
        confirmLabel="Delete loan"
        destructive
        onConfirm={() => {
          if (delTarget) {
            deleteDisbursedLoan(delTarget.id)
            toast.success('Loan and its journal entries removed')
          }
          setDelTarget(null)
        }}
      />
    </div>
  )
}
