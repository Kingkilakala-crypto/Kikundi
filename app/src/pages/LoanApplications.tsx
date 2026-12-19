import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Banknote, Check, Eye, FileText, History, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import {
  loanDueDate,
  loanInterest,
  loanPrincipalOutstanding,
  loanStage,
  loanTotalDue,
  specialLoanConsentReached,
} from '@/lib/loan'
import type { Attachment, Loan } from '@/types'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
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
import { Card, CardContent } from '@/components/ui/card'
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'

function readPdfAttachment(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve({ name: file.name, type: 'application/pdf', dataUrl: String(reader.result) })
    reader.onerror = () => reject(new Error('Could not read the PDF'))
    reader.readAsDataURL(file)
  })
}

export const stageStyle: Record<string, string> = {
  active: 'bg-primary/10 text-primary border-primary/20',
  overdue: 'bg-destructive/10 text-destructive border-destructive/20',
  'bad debt': 'bg-red-500/15 text-red-700 border-red-500/40',
  completed: 'bg-secondary text-muted-foreground border-border',
  'awaiting member consent': 'bg-orange-500/10 text-orange-600 border-orange-500/30',
  'awaiting guarantors': 'bg-purple-500/10 text-purple-600 border-purple-500/30',
  'pending approval': 'bg-amber-500/10 text-amber-600 border-amber-500/30',
  'awaiting disbursement': 'bg-blue-500/10 text-blue-600 border-blue-500/30',
  rejected: 'bg-muted text-muted-foreground border-border',
}

export default function LoanApplications() {
  const { db, addLoan, deleteLoan, updateLoan, respondGuarantor } = useStore()
  const { role, memberId: authMemberId } = useAuth()
  const full = isElevated(role)
  // a logged-in member may apply for a loan for themselves (member choice is locked)
  const selfActive =
    !full && authMemberId
      ? db.members.some((m) => m.id === authMemberId && m.active)
      : false
  const canApply = full || selfActive
  const navigate = useNavigate()
  const micro = db.settings.microfinance
  const needsApproval = micro.loanApprovalLevels > 0
  const activeRates = db.interestRates.filter((r) => r.active)

  const [issueOpen, setIssueOpen] = useState(false)
  const [editing, setEditing] = useState<Loan | null>(null)
  const [memberId, setMemberId] = useState('')
  const [principal, setPrincipal] = useState('')
  const [rateId, setRateId] = useState('')
  const [rate, setRate] = useState('5')
  const [term, setTerm] = useState('6')
  const [issuedAt, setIssuedAt] = useState(todayISO())
  const [guarantorIds, setGuarantorIds] = useState<string[]>([])
  const [purpose, setPurpose] = useState('')
  const [markSpecialLoan, setMarkSpecialLoan] = useState(false)
  const [applicationForm, setApplicationForm] = useState<Attachment | null>(null)

  const [historyLoan, setHistoryLoan] = useState<Loan | null>(null)
  const [toDelete, setToDelete] = useState<Loan | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  // opened from the Members page "Apply for a loan" action — preselect that member
  useEffect(() => {
    const applyFor = searchParams.get('apply')
    if (!applyFor || !full) return
    if (!db.members.some((m) => m.id === applyFor && m.active)) return
    setEditing(null)
    setMemberId(applyFor)
    setPrincipal('')
    setGuarantorIds([])
    setPurpose('')
    setMarkSpecialLoan(false)
    setApplicationForm(null)
    setIssueOpen(true)
    setSearchParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, full, db.members])

  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'
  const memberLoanExposure = (id: string) =>
    db.loans
      .filter((l) => l.memberId === id && l.id !== editing?.id)
      .reduce((sum, l) => sum + loanPrincipalOutstanding(l), 0)

  const openAdd = () => {
    setEditing(null)
    setMemberId(full ? '' : (authMemberId ?? ''))
    setPrincipal('')
    setGuarantorIds([])
    setPurpose('')
    setMarkSpecialLoan(false)
    setApplicationForm(null)
    setIssueOpen(true)
  }

  const openEdit = (l: Loan) => {
    setEditing(l)
    setMemberId(l.memberId)
    setPrincipal(String(l.principal))
    setRate(String(l.monthlyRate))
    setTerm(String(l.termMonths))
    setIssuedAt(l.issuedAt)
    setPurpose(l.purpose)
    setGuarantorIds(l.guarantorIds ?? [])
    setMarkSpecialLoan(l.specialLoan ?? false)
    setApplicationForm(l.applicationForm ?? null)
  }

  const onAttachApplicationForm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.type !== 'application/pdf') {
      toast.error('Only PDF files are allowed')
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error('PDF is too large — keep it under 4 MB')
      return
    }
    try {
      setApplicationForm(await readPdfAttachment(file))
    } catch {
      toast.error('Could not read the PDF')
    }
  }

  const maxLoan = micro.maxLoanAmount > 0 ? micro.maxLoanAmount : 0
  const currentExposure = memberId ? memberLoanExposure(memberId) : 0
  const availableLoan = maxLoan > 0 ? Math.max(0, maxLoan - currentExposure) : 0
  const exceedsLimit = maxLoan > 0 && Number(principal) > 0 && currentExposure + Number(principal) > maxLoan

  const preview = useMemo(() => {
    const p = Number(principal) || 0
    const r = Number(rate) || 0
    const t = Number(term) || 0
    const interest = p * (r / 100) * t
    return { interest, total: p + interest, monthly: t > 0 ? (p + interest) / t : 0 }
  }, [principal, rate, term])

  const submitLoan = (e: React.FormEvent) => {
    e.preventDefault()
    const p = Number(principal)
    const r = Number(rate)
    const t = Number(term)
    if (!memberId) return toast.error('Choose a member')
    if (!Number.isFinite(p) || p <= 0) return toast.error('Principal must be positive')
    if (!Number.isFinite(r) || r < 0) return toast.error('Interest rate cannot be negative')
    if (!Number.isInteger(t) || t <= 0) return toast.error('Term must be whole months, at least 1')
    if (!issuedAt) return toast.error('Choose an issue date')
    if (guarantorIds.length < micro.minGuarantors) {
      return toast.error(
        `At least ${micro.minGuarantors} guarantor${micro.minGuarantors === 1 ? '' : 's'} required per loan — select ${micro.minGuarantors - guarantorIds.length} more`,
      )
    }
    const overLimit = maxLoan > 0 && currentExposure + p > maxLoan
    if (overLimit && !markSpecialLoan) {
      return toast.error("This application exceeds the member's combined loan limit. Mark it as a special loan to request member consent.")
    }
    const specialLoan =
      overLimit
        ? markSpecialLoan
        : Boolean(editing?.specialLoan && editing.memberId === memberId && markSpecialLoan)
    const memberConsent = specialLoan
      ? Object.fromEntries(
          db.members
            .filter((m) => m.active)
            .map((m) => [m.id, m.id === memberId ? ('accepted' as const) : ('pending' as const)]),
        )
      : undefined
    if (editing) {
      // keep each kept guarantor's answer; newly chosen guarantors start as pending
      const consent = editing.guarantorConsent
        ? Object.fromEntries(
            guarantorIds.map((g) => [g, editing.guarantorConsent![g] ?? ('pending' as const)]),
          )
        : guarantorIds.length > 0
          ? Object.fromEntries(guarantorIds.map((g) => [g, 'pending' as const]))
          : undefined
      const approval =
        specialLoan ||
        needsApproval ||
        Boolean(consent && !Object.values(consent).every((answer) => answer === 'accepted'))
          ? 'pending'
          : 'approved'
      updateLoan(editing.id, {
        memberId,
        principal: p,
        monthlyRate: r,
        termMonths: t,
        issuedAt,
        purpose: purpose.trim(),
        guarantorIds,
        guarantorConsent: consent,
        specialLoan,
        memberConsent,
        applicationForm: applicationForm ?? undefined,
        approval,
      })
      toast.success('Loan application updated')
      setEditing(null)
    } else {
      const approval =
        needsApproval ||
        (specialLoan &&
          (!specialLoanConsentReached(memberConsent, 'accepted') || guarantorIds.length > 0))
          ? ('pending' as const)
          : ('approved' as const)
      addLoan({
        memberId,
        principal: p,
        monthlyRate: r,
        termMonths: t,
        issuedAt,
        purpose: purpose.trim(),
        approval,
        guarantorIds,
        specialLoan,
        memberConsent,
        applicationForm: applicationForm ?? undefined,
      })
      toast.success(
        specialLoan
          ? `Special loan application of ${fmtMoney(p)} submitted — waiting for 60% of active members to accept or reject`
          : guarantorIds.length > 0
          ? `Application of ${fmtMoney(p)} sent to the guarantor${guarantorIds.length > 1 ? 's' : ''} first — it reaches approval after they accept`
          : needsApproval
            ? `Loan application of ${fmtMoney(p)} submitted for ${memberName(memberId)} — waiting for approval`
            : `Loan of ${fmtMoney(p)} registered for ${memberName(memberId)}`,
      )
    }
    setIssueOpen(false)
    setMemberId('')
    setPrincipal('')
    setPurpose('')
    setGuarantorIds([])
    setApplicationForm(null)
  }

  // ---- export ----
  const exportHead = ['Member', 'Applied', 'Purpose', 'Principal (TZS)', 'Monthly rate %', 'Term (months)', 'Status']
  const exportRows = () =>
    db.loans.map((l) => [
      memberName(l.memberId),
      fmtDate(l.issuedAt),
      l.purpose,
      l.principal,
      l.monthlyRate,
      l.termMonths,
      l.approval === 'approved' ? (l.disbursedAt ? 'Disbursed' : 'Approved') : l.approval,
    ])
  const exportCsv = () => downloadCsv(`loan-applications-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Loan Applications`,
      `${db.loans.length} applications`,
      `loan-applications-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  return (
    <div>
      <PageHeader
        title="Loan Applications"
        description="Register new loan applications from members and follow each one through approval, disbursement and repayment."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {canApply && (
              <Button onClick={openAdd} disabled={db.members.length === 0}>
                <Plus className="size-4" /> New application
              </Button>
            )}
          </div>
        }
      />

      {db.members.length === 0 ? (
        <EmptyState
          icon={<Banknote className="size-6" />}
          title="Add members first"
          hint="Loans are issued to members, so register at least one member before applying for a loan."
        />
      ) : db.loans.length === 0 ? (
        <EmptyState
          icon={<Banknote className="size-6" />}
          title="No loan applications yet"
          hint="Submit the first loan application to start the lending process."
          action={
            <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {canApply && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> New application
              </Button>
            )}
          </div>
          }
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {db.loans.map((l) => {
            const stage = loanStage(l, db.obligations)
            return (
              <Card key={l.id}>
                <CardContent className="space-y-4 pt-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="flex flex-wrap items-center gap-2 font-bold">
                        {memberName(l.memberId)}
                        {l.specialLoan && (
                          <Badge variant="outline" className="border-orange-500/30 text-orange-600">
                            Special loan
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {l.purpose || 'General loan'} · applied {fmtDate(l.issuedAt)} · due{' '}
                        {fmtDate(loanDueDate(l).toISOString())}
                      </p>
                    </div>
                    <Badge variant="outline" className={stageStyle[stage]}>
                      {stage}
                    </Badge>
                  </div>

                  {(l.guarantorIds?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Guarantors:</span>
                      {l.guarantorIds!.map((g) => {
                        const answer = l.guarantorConsent?.[g]
                        return (
                          <Badge
                            key={g}
                            variant="outline"
                            className={
                              answer === 'accepted'
                                ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                                : answer === 'rejected'
                                  ? 'bg-red-500/10 text-red-600 border-red-500/30'
                                  : 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                            }
                          >
                            {memberName(g)}
                            {answer === 'accepted' ? ' ✓' : answer === 'rejected' ? ' ✗' : ' (waiting)'}
                          </Badge>
                        )
                      })}
                    </div>
                  )}

                  {l.specialLoan && (
                    <div className="space-y-2 text-xs text-muted-foreground">
                      <p>Member consent (60% acceptance required for approval; 60% rejection declines):</p>
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(l.memberConsent ?? {}).map(([id, answer]) => (
                          <Badge
                            key={id}
                            variant="outline"
                            className={
                              answer === 'accepted'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600'
                                : answer === 'rejected'
                                  ? 'border-red-500/30 bg-red-500/10 text-red-600'
                                  : 'border-amber-500/30 bg-amber-500/10 text-amber-600'
                            }
                          >
                            {memberName(id)}
                            {answer === 'accepted' ? ' ✓' : answer === 'rejected' ? ' ✗' : ' (waiting)'}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Principal</p>
                      <p className="nums font-semibold">{fmtMoney(l.principal)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Interest ({l.monthlyRate}% × {l.termMonths} mo)
                      </p>
                      <p className="nums font-semibold">{fmtMoney(loanInterest(l))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Total due</p>
                      <p className="nums font-semibold">{fmtMoney(loanTotalDue(l))}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {authMemberId && l.guarantorConsent?.[authMemberId] === 'pending' && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => {
                            respondGuarantor(l.id, authMemberId, true)
                            toast.success(
                              'You accepted to be a guarantor — the application now waits for approval',
                            )
                          }}
                        >
                          <Check className="size-4" /> Accept as guarantor
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            respondGuarantor(l.id, authMemberId, false)
                            toast.success('You refused — the application has been rejected')
                          }}
                        >
                          <X className="size-4" /> Reject
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/manager/applications/${l.id}`)}
                    >
                      <Eye className="size-4" /> View
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setHistoryLoan(l)}>
                      <History className="size-4" /> Payments ({l.repayments.length})
                    </Button>
                    {full && (l.approval === 'pending' || l.approval === 'rejected') && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(l)}>
                          <Pencil className="size-4" /> Edit
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setToDelete(l)}>
                          <Trash2 className="size-4 text-destructive" /> Delete
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* New / edit application */}
      <Dialog
        open={issueOpen || editing !== null}
        onOpenChange={(o) => {
          if (!o) {
            setIssueOpen(false)
            setEditing(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing
                ? 'Edit loan application'
                : needsApproval
                  ? 'New loan application'
                  : 'Register a loan'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submitLoan} className="space-y-4">
            <div className="space-y-2">
              <Label>Member *</Label>
              {full ? (
                <Select value={memberId} onValueChange={setMemberId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a member" />
                  </SelectTrigger>
                  <SelectContent>
                    {db.members
                      .filter((m) => m.active)
                      .map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="rounded-md border bg-muted px-3 py-2 text-sm font-medium">
                  {memberName(memberId)}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>
                Guarantors
                {micro.minGuarantors > 0
                  ? ` (at least ${micro.minGuarantors} member${micro.minGuarantors === 1 ? '' : 's'})`
                  : ' (optional)'}
              </Label>
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                {db.members.filter((m) => m.active && m.id !== memberId).length === 0 && (
                  <p className="py-2 text-center text-xs text-muted-foreground">
                    {memberId ? 'No other active members available' : 'Choose a member first'}
                  </p>
                )}
                {db.members
                  .filter((m) => m.active && m.id !== memberId)
                  .map((m) => {
                    const checked = guarantorIds.includes(m.id)
                    return (
                      <label
                        key={m.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => {
                            if (v === true) {
                              setGuarantorIds([...guarantorIds, m.id])
                            } else {
                              setGuarantorIds(guarantorIds.filter((g) => g !== m.id))
                            }
                          }}
                        />
                        {m.name}
                      </label>
                    )
                  })}
              </div>
              {guarantorIds.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Selected: {guarantorIds.map((g) => memberName(g)).join(', ')}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="l-principal">Principal (TZS) *</Label>
              <Input
                id="l-principal"
                type="number"
                min="1"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                placeholder="e.g. 500000"
              />
              {maxLoan > 0 && (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p>
                    Combined loan limit: <span className="nums font-semibold">{fmtMoney(maxLoan)}</span>
                  </p>
                  <p>
                    Existing outstanding principal: <span className="nums">{fmtMoney(currentExposure)}</span>
                    {' · '}Available: <span className="nums">{fmtMoney(availableLoan)}</span>
                  </p>
                </div>
              )}
              {(exceedsLimit || (editing?.specialLoan && editing.memberId === memberId)) && (
                <label className="flex cursor-pointer items-start gap-2 rounded-md border border-orange-500/40 bg-orange-500/5 p-3 text-sm">
                  <Checkbox
                    checked={markSpecialLoan}
                    onCheckedChange={(checked) => setMarkSpecialLoan(checked === true)}
                  />
                  <span>
                    <span className="font-semibold">Mark as special loan</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {exceedsLimit
                        ? 'The application needs 60% member acceptance to enter loan approval; 60% rejection declines it.'
                        : 'Keep this as a special loan and require a 60% member acceptance threshold.'}
                    </span>
                  </span>
                </label>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {activeRates.length > 0 ? (
                <div className="space-y-2">
                  <Label>Interest rate *</Label>
                  <Select
                    value={rateId || 'custom'}
                    onValueChange={(v) => {
                      if (v === 'custom') {
                        setRateId('')
                      } else {
                        setRateId(v)
                        const picked = activeRates.find((r) => r.id === v)
                        if (picked) setRate(String(picked.rate))
                      }
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose a rate" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeRates.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} — {r.rate}%
                        </SelectItem>
                      ))}
                      <SelectItem value="custom">Custom rate…</SelectItem>
                    </SelectContent>
                  </Select>
                  {rateId === '' && (
                    <Input
                      id="l-rate"
                      type="number"
                      min="0"
                      step="0.1"
                      value={rate}
                      onChange={(e) => setRate(e.target.value)}
                      placeholder="% per month"
                    />
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="l-rate">Interest (% per month) *</Label>
                  <Input
                    id="l-rate"
                    type="number"
                    min="0"
                    step="0.1"
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="l-term">Term (months) *</Label>
                <Input
                  id="l-term"
                  type="number"
                  min="1"
                  step="1"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="l-date">Application date *</Label>
                <Input
                  id="l-date"
                  type="date"
                  value={issuedAt}
                  onChange={(e) => setIssuedAt(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="l-purpose">Purpose</Label>
                <Input
                  id="l-purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Business stock"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="l-application-form">Loan application form (PDF)</Label>
              {applicationForm ? (
                <div className="flex items-center gap-2 rounded-md border p-2 text-sm">
                  <FileText className="size-5 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate">{applicationForm.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove application form"
                    onClick={() => setApplicationForm(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ) : (
                <Input
                  id="l-application-form"
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={onAttachApplicationForm}
                />
              )}
              <p className="text-xs text-muted-foreground">PDF only, up to 4 MB.</p>
            </div>
            <div className="space-y-1 rounded-lg bg-secondary px-3 py-2.5 text-sm">
              <p>
                Interest: <span className="nums font-bold">{fmtMoney(preview.interest)}</span> · Total
                due: <span className="nums font-bold">{fmtMoney(preview.total)}</span>
              </p>
              <p className="text-muted-foreground">
                Suggested installment: <span className="nums font-semibold">{fmtMoney(preview.monthly)}</span> / month
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIssueOpen(false)
                  setEditing(null)
                }}
              >
                Cancel
              </Button>
              <Button type="submit">
                {editing ? 'Save changes' : needsApproval ? 'Submit application' : 'Register loan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Payment history */}
      <Dialog open={historyLoan !== null} onOpenChange={(o) => !o && setHistoryLoan(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Payment history — {historyLoan ? memberName(historyLoan.memberId) : ''}</DialogTitle>
          </DialogHeader>
          {historyLoan && historyLoan.repayments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <ul className="divide-y">
              {historyLoan?.repayments
                .slice()
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-2.5 text-sm">
                    <span>{fmtDate(r.date)}</span>
                    <span className="nums font-semibold">{fmtMoney(r.amount)}</span>
                  </li>
                ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this loan?"
        description={`The loan for ${toDelete ? memberName(toDelete.memberId) : ''} and its payment history will be removed. This cannot be undone.`}
        onConfirm={() => {
          if (toDelete) {
            deleteLoan(toDelete.id)
            toast.success('Loan deleted')
          }
          setToDelete(null)
        }}
      />
    </div>
  )
}
