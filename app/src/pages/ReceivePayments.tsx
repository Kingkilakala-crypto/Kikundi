import { useEffect, useMemo, useState } from 'react'
import { Check, Eye, FileText, HandCoins, Hourglass, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { loanOutstanding } from '@/lib/loan'
import { obligationPenalty, obligationStatus } from '@/lib/obligations'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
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
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import type { Attachment, JournalEntry, PendingPayment } from '@/types'

type PayType = 'loan' | 'saving' | 'latefine' | 'fine' | 'contribution' | 'other'

const PAY_TYPE_LABEL: Record<PayType, string> = {
  loan: 'Loan repayment',
  saving: 'Saving (monthly)',
  latefine: 'Late fine',
  fine: 'Fine',
  contribution: 'Contribution',
  other: 'Other',
}

/** Toast wording for direct (non-loan) payments. */
const RECEIVED_LABEL: Record<Exclude<PayType, 'loan'>, string> = {
  saving: 'Saving payment',
  latefine: 'Late fine',
  fine: 'Fine',
  contribution: 'Contribution',
  other: 'Payment',
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('read failed'))
    r.readAsDataURL(blob)
  })
}

/** Pictures are downscaled so they fit in local storage; PDFs are stored as-is. */
async function fileToAttachment(file: File): Promise<Attachment> {
  const dataUrl = await readAsDataUrl(file)
  if (!file.type.startsWith('image/')) return { name: file.name, type: file.type, dataUrl }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('bad image'))
    i.src = dataUrl
  })
  const max = 1400
  const scale = Math.min(1, max / Math.max(img.width, img.height))
  if (scale === 1 && file.size < 900 * 1024) {
    return { name: file.name, type: file.type, dataUrl }
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return { name: file.name, type: 'image/jpeg', dataUrl: canvas.toDataURL('image/jpeg', 0.85) }
}

/** One received payment — every journal entry it created shares one groupId. */
interface ReceiptGroup {
  key: string
  date: string
  reference: string
  memo: string
  amount: number
  entries: JournalEntry[]
}

export default function ReceivePayments() {
  const {
    db,
    addRepayment,
    payObligation,
    replaceReceipt,
    deleteReceipt,
    addPendingPayment,
    updatePendingPayment,
    deletePendingPayment,
    approvePendingPayment,
  } = useStore()
  const { role, memberId: authMemberId } = useAuth()
  const full = isElevated(role)
  const [viewing, setViewing] = useState<ReceiptGroup | null>(null)
  const [toDelete, setToDelete] = useState<ReceiptGroup | null>(null)
  const [pendingToReject, setPendingToReject] = useState<PendingPayment | null>(null)
  const [editingPending, setEditingPending] = useState<PendingPayment | null>(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [perPage, setPerPage] = useState(10)
  const micro = db.settings.microfinance
  const today = todayISO()

  const [open, setOpen] = useState(false)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [memberId, setMemberId] = useState('')
  const [payType, setPayType] = useState<PayType>('loan')
  const [loanId, setLoanId] = useState('')
  const [obligationId, setObligationId] = useState('')
  const [includePenalty, setIncludePenalty] = useState(true)
  const [description, setDescription] = useState('')
  const [depositAccountId, setDepositAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const ownMember = !full
    ? db.members.find((m) => m.id === authMemberId)
    : undefined

  useEffect(() => {
    if (!full && authMemberId && memberId !== authMemberId) {
      setMemberId(authMemberId)
      setLoanId('')
      setObligationId('')
    }
  }, [full, authMemberId, memberId])

  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'
  const accountName = (id: string) => db.accounts.find((a) => a.id === id)?.name ?? 'Unknown'

  const cashAccounts = db.accounts.filter(
    (a) => a.type === 'Cash and cash equivalents' && a.active,
  )

  // loans with money still owed (for the selected member)
  const payableLoans = db.loans.filter((l) => l.disbursedAt && loanOutstanding(l, db.obligations) > 0)
  const memberLoans = payableLoans.filter((l) => l.memberId === memberId)
  const selectedLoan = db.loans.find((l) => l.id === loanId) ?? null

  // unpaid saving obligations of the member (incl. penalty preview)
  const memberSavingObligations = db.obligations.filter(
    (o) => o.memberId === memberId && o.kind === 'saving' && o.amount - o.paid > 0,
  )
  // saving obligations whose late fine is due (for the "Late fine" payment type)
  const memberLateFineObligations = memberSavingObligations.filter(
    (o) => obligationPenalty(o, micro, today) > 0,
  )
  // unpaid fine obligations of the member
  const memberFineObligations = db.obligations.filter(
    (o) => o.memberId === memberId && o.kind === 'fine' && o.amount - o.paid > 0,
  )
  // unpaid contribution obligations of the member
  const memberContributionObligations = db.obligations.filter(
    (o) => o.memberId === memberId && o.kind === 'contribution' && o.amount - o.paid > 0,
  )
  // unpaid "other" liabilities of the member
  const memberOtherObligations = db.obligations.filter(
    (o) => o.memberId === memberId && o.kind === 'other' && o.amount - o.paid > 0,
  )
  const selectedObligation = db.obligations.find((o) => o.id === obligationId) ?? null
  const selectedPenalty =
    selectedObligation && payType !== 'fine'
      ? obligationPenalty(selectedObligation, micro, payType === 'latefine' ? date : today)
      : 0

  // receipts from the journal, grouped by payment (one payment = one row)
  const receipts = useMemo<ReceiptGroup[]>(() => {
    const groups = new Map<string, JournalEntry[]>()
    for (const e of db.journal) {
      if (!/^(PMT|OBL|FINE)-/.test(e.reference)) continue
      const key = e.groupId ?? e.id
      const list = groups.get(key)
      if (list) list.push(e)
      else groups.set(key, [e])
    }
    return [...groups.entries()]
      .map(([key, entries]) => {
        const sorted = [...entries].sort((a, b) => a.reference.localeCompare(b.reference))
        const first = sorted[0]
        return {
          key,
          date: first.date,
          reference: first.reference,
          memo:
            sorted.length > 1
              ? `${first.memo} (+${sorted.length - 1} more)`
              : first.memo,
          amount: sorted.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.debit, 0), 0),
          entries: sorted,
        }
      })
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [db.journal])

  // payments recorded by normal members, waiting for approval — elevated roles see
  // them all, a normal member sees only their own
  const pendingList = useMemo(() => {
    const all = full
      ? db.pendingPayments
      : db.pendingPayments.filter((p) => p.createdBy === authMemberId)
    return [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [db.pendingPayments, full, authMemberId])

  const pendingTarget = (p: PendingPayment): string => {
    if (p.payType === 'loan') {
      const l = db.loans.find((x) => x.id === p.loanId)
      return l ? l.purpose || 'General loan' : 'Loan'
    }
    return db.obligations.find((x) => x.id === p.obligationId)?.label ?? PAY_TYPE_LABEL[p.payType]
  }

  // date range + text search
  const filtered = useMemo(
    () =>
      receipts.filter((r) => {
        if (fromDate && r.date < fromDate) return false
        if (toDate && r.date > toDate) return false
        const q = search.trim().toLowerCase()
        if (q && !`${r.reference} ${r.memo}`.toLowerCase().includes(q)) return false
        return true
      }),
    [receipts, fromDate, toDate, search],
  )
  const recent = filtered.slice(0, perPage)

  // ---- export ----
  const exportHead = ['Date', 'Reference', 'Description', 'Amount (TZS)']
  const exportRows = () => filtered.map((r) => [fmtDate(r.date), r.reference, r.memo, r.amount])
  const filterLabel = `${fromDate || 'start'} to ${toDate || 'today'}${search ? ` · "${search}"` : ''}`
  const exportCsv = () => downloadCsv(`receipts-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Receipts`,
      filterLabel,
      `receipts-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  const resetForm = () => {
    setEditingKey(null)
    setEditingPending(null)
    setMemberId(full ? '' : (authMemberId ?? ''))
    setPayType('loan')
    setLoanId('')
    setObligationId('')
    setIncludePenalty(true)
    setDescription('')
    setDepositAccountId('')
    setAmount('')
    setDate(todayISO())
    setAttachment(null)
  }

  const onAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const isImage = file.type.startsWith('image/')
    if (!isImage && file.type !== 'application/pdf') {
      toast.error('Only pictures and PDF files are allowed')
      return
    }
    if (!isImage && file.size > 4 * 1024 * 1024) {
      toast.error('PDF is too large — keep it under 4 MB')
      return
    }
    try {
      setAttachment(await fileToAttachment(file))
    } catch {
      toast.error('Could not read that file')
    }
  }

  const openNew = () => {
    resetForm()
    setOpen(true)
  }

  /** Prefill the same full form from an existing payment group. */
  const openEdit = (g: ReceiptGroup) => {
    const e0 = g.entries[0]
    let pt: PayType = 'loan'
    let mId = ''
    let lId = ''
    let oId = ''
    if (e0.refKind === 'repayment' && e0.refId) {
      const loan = db.loans.find((l) => l.repayments.some((r) => r.id === e0.refId))
      if (loan) {
        pt = 'loan'
        lId = loan.id
        mId = loan.memberId
      }
    } else if (e0.refKind === 'obligation' && e0.refId) {
      const obl = db.obligations.find((o) => o.id === e0.refId)
      if (obl) {
        if (e0.lateFine) pt = 'latefine'
        else if (obl.kind === 'fine') pt = 'fine'
        else if (obl.kind === 'contribution') pt = 'contribution'
        else if (obl.kind === 'other') pt = 'other'
        else pt = 'saving'
        oId = obl.id
        mId = obl.memberId
      }
    } else if (e0.refKind === 'fine' && e0.refId) {
      pt = 'fine'
      mId = e0.refId
    }
    setEditingKey(g.key)
    setPayType(pt)
    setMemberId(mId)
    setLoanId(lId)
    setObligationId(oId)
    setIncludePenalty(true)
    setDescription('')
    setDepositAccountId(e0.lines.find((l) => l.debit > 0)?.accountId ?? '')
    setAmount(String(g.amount))
    setDate(e0.date)
    setAttachment(g.entries.find((e) => e.attachment)?.attachment ?? null)
    setOpen(true)
  }

  /** Prefill the form from a pending payment so the member can correct it. */
  const openEditPending = (p: PendingPayment) => {
    if (!full && p.createdBy !== authMemberId) {
      toast.error('You can only edit payments for your own account')
      return
    }
    setEditingKey(null)
    setEditingPending(p)
    setMemberId(p.memberId)
    setPayType(p.payType)
    setLoanId(p.loanId ?? '')
    setObligationId(p.obligationId ?? '')
    setIncludePenalty(true)
    setDescription(p.description ?? '')
    setDepositAccountId(p.depositAccountId ?? '')
    setAmount(String(p.amount))
    setDate(p.date)
    setAttachment(p.attachment ?? null)
    setOpen(true)
  }

  const approve = (p: PendingPayment) => {
    const error = approvePendingPayment(p.id)
    if (error) return toast.error(error)
    toast.success(`Payment of ${fmtMoney(p.amount)} from ${memberName(p.memberId)} approved and posted`)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const a = Number(amount)
    if (!memberId) return toast.error('Choose a member')
    if (!full && memberId !== authMemberId) {
      return toast.error('Normal members can only make payments for their own account')
    }
    if (!Number.isFinite(a) || a <= 0) return toast.error('Amount must be positive')
    if (!date) return toast.error('Choose a date')
    if (payType === 'latefine') {
      if (!selectedObligation) return toast.error('Choose the saving whose late fine to pay')
      const previousPayment = editingKey
        ? receipts
            .find((receipt) => receipt.key === editingKey)
            ?.entries.filter(
              (entry) => entry.lateFine && entry.refId === selectedObligation.id,
            )
            .reduce((sum, entry) => sum + entry.lines.reduce((total, line) => total + line.debit, 0), 0) ?? 0
        : 0
      const fineDue = selectedPenalty + previousPayment
      if (fineDue <= 0) return toast.error('There is no late fine due for this saving')
      if (a > fineDue) {
        return toast.error(`Late fine due is ${fmtMoney(fineDue)}`)
      }
    }
    if (payType === 'loan' && !loanId) return toast.error('Choose a loan')
    if (payType !== 'loan' && !obligationId) {
      return toast.error(
        payType === 'saving'
          ? 'Choose the saving obligation to pay'
          : payType === 'latefine'
            ? 'Choose the saving whose late fine to pay'
            : payType === 'fine'
              ? 'Choose the fine to pay'
              : payType === 'contribution'
                ? 'Choose the contribution to pay'
                : 'Choose the liability to pay',
      )
    }

    if (payType === 'loan' && !editingKey && !editingPending) {
      const outstanding = selectedLoan ? loanOutstanding(selectedLoan, db.obligations) : 0
      if (!micro.allowLoanOverpay && a > outstanding) {
        return toast.error(`Overpayment is not allowed — outstanding balance is ${fmtMoney(outstanding)}`)
      }
    }

    if (editingKey) {
      replaceReceipt(editingKey, {
        payType,
        memberId,
        loanId: payType === 'loan' ? loanId : undefined,
        obligationId: payType !== 'loan' ? obligationId : undefined,
        amount: a,
        date,
        depositAccountId: depositAccountId || undefined,
        attachment: attachment ?? undefined,
      })
      toast.success('Payment updated')
    } else if (editingPending) {
      updatePendingPayment(editingPending.id, {
        payType,
        memberId,
        loanId: payType === 'loan' ? loanId : undefined,
        obligationId: payType !== 'loan' ? obligationId : undefined,
        amount: a,
        date,
        depositAccountId: depositAccountId || undefined,
        description: description.trim() || undefined,
        attachment: attachment ?? undefined,
      })
      toast.success('Pending payment updated — it still needs approval')
    } else if (!full) {
      // normal member: the payment waits for approval and is not posted to the books yet
      addPendingPayment({
        createdBy: authMemberId ?? '',
        payType,
        memberId,
        loanId: payType === 'loan' ? loanId : undefined,
        obligationId: payType !== 'loan' ? obligationId : undefined,
        amount: a,
        date,
        depositAccountId: depositAccountId || undefined,
        description: description.trim() || undefined,
        attachment: attachment ?? undefined,
      })
      toast.success('Payment sent for approval — the Accountant will record it')
    } else if (payType === 'loan') {
      addRepayment(loanId, { date, amount: a }, depositAccountId || undefined, attachment ?? undefined)
      toast.success(`Loan payment of ${fmtMoney(a)} received from ${memberName(memberId)}`)
    } else {
      payObligation(obligationId, a, date, depositAccountId || undefined, payType === 'latefine', attachment ?? undefined)
      toast.success(
        `${RECEIVED_LABEL[payType as Exclude<PayType, 'loan'>]} of ${fmtMoney(a)} received from ${memberName(memberId)}`,
      )
    }
    setOpen(false)
  }

  return (
    <div>
      <PageHeader
        title="Receive Payment"
        description="Record loan payments, monthly savings, late fines and fines received from members."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            <Button onClick={openNew} disabled={db.members.length === 0}>
              <Plus className="size-4" /> New payment
            </Button>
          </div>
        }
      />

      {/* filters */}
      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">To</Label>
            <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-40" />
          </div>
          <div className="min-w-48 flex-1 space-y-1">
            <Label className="text-xs">Search</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Reference or description…"
            />
          </div>
          <Button variant="secondary">
            <Search className="size-4" /> Search
          </Button>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            Show
            <Select value={String(perPage)} onValueChange={(v) => setPerPage(Number(v))}>
              <SelectTrigger className="h-9 w-20">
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
        </CardContent>
      </Card>

      {/* payments waiting for approval */}
      {pendingList.length > 0 && (
        <Card className="mb-4 border-amber-300/60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Hourglass className="size-4 text-amber-600" />
              {full
                ? `Pending approval (${pendingList.length})`
                : `Your payments waiting for approval (${pendingList.length})`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Member</TableHead>
                  <TableHead className="max-md:hidden">Type</TableHead>
                  <TableHead className="max-md:hidden">For</TableHead>
                  {full && <TableHead className="max-md:hidden">Recorded by</TableHead>}
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingList.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{fmtDate(p.date)}</TableCell>
                    <TableCell className="font-medium">{memberName(p.memberId)}</TableCell>
                    <TableCell className="max-md:hidden">{PAY_TYPE_LABEL[p.payType]}</TableCell>
                    <TableCell className="max-md:hidden">{pendingTarget(p)}</TableCell>
                    {full && (
                      <TableCell className="max-md:hidden">{memberName(p.createdBy)}</TableCell>
                    )}
                    <TableCell className="nums text-right">{fmtMoney(p.amount)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {full ? (
                          <>
                            <Button size="sm" onClick={() => approve(p)}>
                              <Check className="size-4" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPendingToReject(p)}
                            >
                              <X className="size-4" /> Reject
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Edit pending payment"
                            onClick={() => openEditPending(p)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-3 text-xs text-muted-foreground">
              {full
                ? 'Approved payments are posted to the accounts and reports immediately. Rejected payments are removed.'
                : 'These payments are not yet recorded in the accounts or reports. You can still edit them — only an Accountant, Chairperson or Secretary can approve or reject them.'}
            </p>
          </CardContent>
        </Card>
      )}

      {recent.length === 0 ? (
        <EmptyState
          icon={<HandCoins className="size-6" />}
          title="No payments found"
          hint="Try widening the date range or clearing the search."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Receipts ({filtered.length}{filtered.length > recent.length ? ` — showing ${recent.length}` : ''})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell>{fmtDate(r.date)}</TableCell>
                    <TableCell>{r.reference}</TableCell>
                    <TableCell>{r.memo}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(r.amount)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="View receipt"
                          onClick={() => setViewing(r)}
                        >
                          <Eye className="size-4" />
                        </Button>
                        {full && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit receipt"
                              onClick={() => openEdit(r)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Delete receipt"
                              onClick={() => setToDelete(r)}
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
          </CardContent>
        </Card>
      )}

      {/* New / Edit payment dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingPending ? 'Edit pending payment' : editingKey ? 'Edit payment' : 'New payment'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Member *</Label>
              <Select
                value={memberId}
                disabled={!full}
                onValueChange={(v) => {
                  setMemberId(v)
                  setLoanId('')
                  setObligationId('')
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={full ? 'Choose a member' : ownMember?.name ?? 'Your member account'} />
                </SelectTrigger>
                <SelectContent>
                  {(full
                    ? db.members.filter((m) => m.active)
                    : db.members.filter((m) => m.id === authMemberId)
                  ).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Payment type *</Label>
              <Select
                value={payType}
                onValueChange={(v) => {
                  setPayType(v as PayType)
                  setLoanId('')
                  setObligationId('')
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="loan">Loan repayment</SelectItem>
                  <SelectItem value="saving">Saving (monthly)</SelectItem>
                  <SelectItem value="latefine">Late fine (saving penalty)</SelectItem>
                  <SelectItem value="fine">Fine</SelectItem>
                  <SelectItem value="contribution">Contribution</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {payType === 'loan' && (
              <div className="space-y-2">
                <Label>Loan with balance *</Label>
                <Select value={loanId} onValueChange={setLoanId} disabled={!memberId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={memberId ? 'Choose a loan' : 'Choose a member first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(editingKey || editingPending
                      ? db.loans.filter((l) => l.memberId === memberId && l.disbursedAt)
                      : memberLoans
                    ).map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.purpose || 'General loan'} — {fmtMoney(l.principal)} (
                        {fmtMoney(loanOutstanding(l, db.obligations))} left)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {memberId && !editingKey && !editingPending && memberLoans.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    This member has no disbursed loan with an outstanding balance.
                  </p>
                )}
                {selectedLoan && (
                  <p className="text-xs text-muted-foreground">
                    Outstanding balance:{' '}
                    <span className="nums font-semibold">{fmtMoney(loanOutstanding(selectedLoan, db.obligations))}</span>
                  </p>
                )}
              </div>
            )}

            {payType === 'saving' && (
              <div className="space-y-2">
                <Label>Saving obligation *</Label>
                <Select value={obligationId} onValueChange={setObligationId} disabled={!memberId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={memberId ? 'Choose the month' : 'Choose a member first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(editingKey || editingPending
                      ? db.obligations.filter((o) => o.memberId === memberId && o.kind === 'saving')
                      : memberSavingObligations
                    ).map((o) => {
                      const st = obligationStatus(o, micro, today)
                      return (
                        <SelectItem key={o.id} value={o.id}>
                          {o.label} — {fmtMoney(st.balance)} due
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
                {memberId && !editingKey && !editingPending && memberSavingObligations.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    This member has no unpaid saving obligations.
                  </p>
                )}
                {selectedObligation && selectedPenalty > 0 && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={includePenalty}
                      onCheckedChange={(v) => setIncludePenalty(v === true)}
                    />
                    Include late fine of{' '}
                    <span className="nums font-semibold">{fmtMoney(selectedPenalty)}</span>
                  </label>
                )}
                {selectedObligation && (
                  <p className="text-xs text-muted-foreground">
                    Amount due:{' '}
                    <span className="nums font-semibold">
                      {fmtMoney(
                        selectedObligation.amount -
                          selectedObligation.paid +
                          (includePenalty ? selectedPenalty : 0),
                      )}
                    </span>
                  </p>
                )}
              </div>
            )}

            {payType === 'latefine' && (
              <div className="space-y-2">
                <Label>Saving with late fine *</Label>
                <Select
                  value={obligationId}
                  onValueChange={(v) => {
                    setObligationId(v)
                    const o = db.obligations.find((x) => x.id === v)
                    if (o) setAmount(String(obligationPenalty(o, micro, today)))
                  }}
                  disabled={!memberId}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={memberId ? 'Choose the month' : 'Choose a member first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(editingKey || editingPending
                      ? db.obligations.filter((o) => o.memberId === memberId && o.kind === 'saving')
                      : memberLateFineObligations
                    ).map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label} — late fine {fmtMoney(obligationPenalty(o, micro, today))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {memberId && !editingKey && !editingPending && memberLateFineObligations.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    This member has no late fine due on savings.
                  </p>
                )}
              </div>
            )}

            {payType === 'fine' && (
              <div className="space-y-2">
                <Label>Fine to pay *</Label>
                <Select
                  value={obligationId}
                  onValueChange={(v) => {
                    setObligationId(v)
                    const o = db.obligations.find((x) => x.id === v)
                    if (o) setAmount(String(o.amount - o.paid))
                  }}
                  disabled={!memberId}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={memberId ? 'Choose the fine' : 'Choose a member first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(editingKey || editingPending
                      ? db.obligations.filter((o) => o.memberId === memberId && o.kind === 'fine')
                      : memberFineObligations
                    ).map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label} — {fmtMoney(o.amount - o.paid)} due
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {memberId && !editingKey && !editingPending && memberFineObligations.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    This member has no unpaid fines. Add one from Member balance → Add liability.
                  </p>
                )}
              </div>
            )}

            {(payType === 'contribution' || payType === 'other') && (
              <div className="space-y-2">
                <Label>{payType === 'contribution' ? 'Contribution to pay *' : 'Liability to pay *'}</Label>
                <Select
                  value={obligationId}
                  onValueChange={(v) => {
                    setObligationId(v)
                    const o = db.obligations.find((x) => x.id === v)
                    if (o) setAmount(String(o.amount - o.paid))
                  }}
                  disabled={!memberId}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={memberId ? 'Choose what to pay' : 'Choose a member first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(editingKey || editingPending
                      ? db.obligations.filter((o) => o.memberId === memberId && o.kind === payType)
                      : payType === 'contribution'
                        ? memberContributionObligations
                        : memberOtherObligations
                    ).map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label} — {fmtMoney(o.amount - o.paid)} due
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {memberId &&
                  !editingKey &&
                  !editingPending &&
                  (payType === 'contribution'
                    ? memberContributionObligations
                    : memberOtherObligations
                  ).length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      {payType === 'contribution'
                        ? 'This member has no unpaid contributions.'
                        : 'This member has no other unpaid liabilities. Add one from Member balance → Add liability.'}
                    </p>
                  )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="p-desc">Description</Label>
              <Input
                id="p-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note for this payment"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="p-amount">Amount (TZS) *</Label>
                <Input
                  id="p-amount"
                  type="number"
                  min="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 100000"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="p-date">Payment date *</Label>
                <Input id="p-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Deposit account (bank / cash)</Label>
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
              <Label htmlFor="p-attach">Attachment (picture or PDF)</Label>
              {attachment ? (
                <div className="flex items-center gap-2 rounded-md border p-2 text-sm">
                  {attachment.type.startsWith('image/') ? (
                    <img
                      src={attachment.dataUrl}
                      alt={attachment.name}
                      className="size-10 rounded object-cover"
                    />
                  ) : (
                    <FileText className="size-5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1 truncate">{attachment.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove attachment"
                    onClick={() => setAttachment(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ) : (
                <Input
                  id="p-attach"
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={onAttachFile}
                />
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <HandCoins className="size-4" />{' '}
                {editingKey || editingPending
                  ? 'Save changes'
                  : full
                    ? 'Receive payment'
                    : 'Send for approval'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View receipt — shows every entry the payment created */}
      <Dialog open={viewing !== null} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {viewing?.reference} — {viewing ? fmtDate(viewing.date) : ''}
            </DialogTitle>
          </DialogHeader>
          {viewing && (
            <>
              <p className="text-sm text-muted-foreground">{viewing.memo}</p>
              {(() => {
                const att = viewing.entries.find((e) => e.attachment)?.attachment
                if (!att) return null
                return (
                  <div className="mb-3 space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">Attachment</p>
                    {att.type.startsWith('image/') ? (
                      <a href={att.dataUrl} target="_blank" rel="noreferrer">
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="max-h-48 rounded-md border"
                        />
                      </a>
                    ) : (
                      <a
                        href={att.dataUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm underline"
                      >
                        <FileText className="size-4" /> {att.name} (open PDF)
                      </a>
                    )}
                  </div>
                )
              })()}
              {viewing.entries.map((e) => (
                <div key={e.id} className="mb-3">
                  {viewing.entries.length > 1 && (
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">
                      {e.reference} — {e.memo}
                    </p>
                  )}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Account</TableHead>
                        <TableHead className="text-right">Debit</TableHead>
                        <TableHead className="text-right">Credit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {e.lines.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell>{accountName(l.accountId)}</TableCell>
                          <TableCell className="nums text-right">
                            {l.debit > 0 ? fmtMoney(l.debit) : '—'}
                          </TableCell>
                          <TableCell className="nums text-right">
                            {l.credit > 0 ? fmtMoney(l.credit) : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ))}
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewing(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete receipt ${toDelete?.reference}?`}
        description="Every journal entry of this payment will be removed and the linked loan payment or liability payment will be reversed."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (toDelete) {
            deleteReceipt(toDelete.key)
            toast.success(`Receipt ${toDelete.reference} deleted`)
          }
          setToDelete(null)
        }}
      />

      <ConfirmDialog
        open={pendingToReject !== null}
        onOpenChange={(o) => !o && setPendingToReject(null)}
        title={`Reject this payment of ${pendingToReject ? fmtMoney(pendingToReject.amount) : ''}?`}
        description={`The payment recorded by ${pendingToReject ? memberName(pendingToReject.createdBy) : ''} will be removed without being posted to the accounts.`}
        confirmLabel="Reject"
        onConfirm={() => {
          if (pendingToReject) {
            deletePendingPayment(pendingToReject.id)
            toast.success('Pending payment rejected')
          }
          setPendingToReject(null)
        }}
      />
    </div>
  )
}
