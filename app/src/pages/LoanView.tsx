import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { AlertTriangle, ArrowLeft, Download, ShieldCheck, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import {
  loanInterest,
  loanInterestDue,
  loanLatePenalty,
  loanOutstanding,
  loanRepaid,
  loanStage,
  loanTotalDue,
} from '@/lib/loan'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ConfirmDialog, EmptyState } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import { stageStyle } from '@/pages/LoanApplications'

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold">{value}</p>
    </div>
  )
}

export default function LoanView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { db, waiveLoanInterest, waiveLoanPenalty, declareBadDebt } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const [confirmAction, setConfirmAction] = useState<
    'interest' | 'penalty' | 'baddebt' | null
  >(null)

  const loan = db.loans.find((l) => l.id === id)
  const member = loan ? db.members.find((m) => m.id === loan.memberId) : undefined

  // suggested installment schedule — flat rate, equal monthly installments
  const schedule = useMemo(() => {
    if (!loan) return []
    const interest = loanInterest(loan)
    const total = loanTotalDue(loan)
    const perMonth = total / loan.termMonths
    const principalPart = loan.principal / loan.termMonths
    const interestPart = interest / loan.termMonths
    const rows = []
    let balance = total
    for (let i = 1; i <= loan.termMonths; i++) {
      const due = new Date(loan.issuedAt)
      due.setMonth(due.getMonth() + i)
      balance -= perMonth
      rows.push({
        n: i,
        dueDate: due.toISOString().slice(0, 10),
        installment: perMonth,
        principal: principalPart,
        interest: interestPart,
        balance: Math.max(0, balance),
      })
    }
    return rows
  }, [loan])

  if (!loan) {
    return (
      <EmptyState
        icon={<UserRound className="size-6" />}
        title="Loan not found"
        hint="This loan may have been deleted."
        action={
          <Button variant="outline" onClick={() => navigate('/manager/applications')}>
            <ArrowLeft className="size-4" /> Back to Loan Applications
          </Button>
        }
      />
    )
  }

  const stage = loanStage(loan, db.obligations)
  const repaid = loanRepaid(loan)
  const guarantors = (loan.guarantorIds ?? [])
    .map((g) => db.members.find((m) => m.id === g))
    .filter(Boolean)

  const today = todayISO()
  const interestDue = loanInterestDue(loan)
  const penaltyDue = loanLatePenalty(loan, db.obligations, db.settings.microfinance, today)
  const memberInactive = member ? !member.active : false
  const showRecovery =
    !loan.badDebtAt && loan.disbursedAt && (stage === 'overdue' || memberInactive)

  // ---- export ----
  const schedHead = ['#', 'Due date', 'Installment (TZS)', 'Principal (TZS)', 'Interest (TZS)', 'Balance (TZS)']
  const schedRows = () =>
    schedule.map((r) => [r.n, fmtDate(r.dueDate), r.installment, r.principal, r.interest, r.balance])
  const exportCsv = () =>
    downloadCsv(`loan-${member?.name ?? 'loan'}-${dateSlug()}.csv`, schedHead, schedRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Loan schedule: ${member?.name ?? ''}`,
      `${loan.purpose || 'General loan'} · Principal ${fmtMoney(loan.principal)} · ${loan.monthlyRate}% × ${loan.termMonths} months · ${stage}`,
      `loan-schedule-${dateSlug()}.pdf`,
      schedHead,
      schedRows().map((r) => ({ cells: r })),
    )

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" onClick={() => navigate('/manager/applications')}>
          <ArrowLeft className="size-4" /> Back
        </Button>
        <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
      </div>

      {/* Loan summary */}
      <Card className="mb-6">
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-base">
            {loan.purpose || 'General loan'} — {member?.name ?? 'Unknown member'}
          </CardTitle>
          <Badge variant="outline" className={stageStyle[stage]}>
            {stage}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Principal" value={<span className="nums">{fmtMoney(loan.principal)}</span>} />
          <Detail
            label={`Interest (${loan.monthlyRate}% × ${loan.termMonths} mo)`}
            value={<span className="nums">{fmtMoney(loanInterest(loan))}</span>}
          />
          <Detail label="Total due" value={<span className="nums">{fmtMoney(loanTotalDue(loan))}</span>} />
          <Detail label="Outstanding" value={<span className="nums">{fmtMoney(loanOutstanding(loan, db.obligations))}</span>} />
          <Detail label="Applied" value={fmtDate(loan.issuedAt)} />
          <Detail label="Disbursed" value={loan.disbursedAt ? fmtDate(loan.disbursedAt) : '—'} />
          <Detail label="Term" value={`${loan.termMonths} months`} />
          <Detail label="Repaid so far" value={<span className="nums">{fmtMoney(repaid)}</span>} />
        </CardContent>
      </Card>

      {loan.applicationForm && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-base">Loan application form</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="truncate text-sm text-muted-foreground">{loan.applicationForm.name}</p>
            <Button asChild variant="outline">
              <a href={loan.applicationForm.dataUrl} download={loan.applicationForm.name}>
                <Download className="size-4" /> Download PDF
              </a>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Recovery actions — overdue loan or inactive member */}
      {loan.badDebtAt ? (
        <Card className="mb-6 border-red-500/40 bg-red-500/5">
          <CardContent className="flex items-center gap-3 pt-6">
            <AlertTriangle className="size-5 text-red-600" />
            <p className="text-sm">
              This loan was declared a <strong>bad debt</strong> on{' '}
              <strong>{fmtDate(loan.badDebtAt)}</strong> and written off. No further interest or
              penalty is charged on it.
            </p>
          </CardContent>
        </Card>
      ) : (
        full && showRecovery && (
          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4 text-destructive" /> Recovery actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {memberInactive
                  ? 'This member is inactive. You can clear unpaid charges or write the loan off.'
                  : 'This loan is overdue. You can clear unpaid charges or write the loan off.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={interestDue <= 0}
                  onClick={() => setConfirmAction('interest')}
                >
                  Clear interest{interestDue > 0 ? ` (${fmtMoney(interestDue)})` : ''}
                </Button>
                <Button
                  variant="outline"
                  disabled={penaltyDue <= 0}
                  onClick={() => setConfirmAction('penalty')}
                >
                  Clear penalty{penaltyDue > 0 ? ` (${fmtMoney(penaltyDue)})` : ''}
                </Button>
                <Button variant="destructive" onClick={() => setConfirmAction('baddebt')}>
                  Declare bad debt
                </Button>
              </div>
            </CardContent>
          </Card>
        )
      )}

      {/* Guarantors */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4" /> Guarantors ({guarantors.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {guarantors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No guarantors attached to this loan.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {guarantors.map((g) => (
                <div key={g!.id} className="rounded-lg border p-3">
                  <p className="font-semibold">{g!.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {g!.phone} · member since {fmtDate(g!.joinedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Suggested installment schedule */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">
            Suggested installment schedule ({loan.termMonths} months)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Due date</TableHead>
                <TableHead className="text-right">Installment</TableHead>
                <TableHead className="text-right max-md:hidden">Principal</TableHead>
                <TableHead className="text-right max-md:hidden">Interest</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedule.map((r) => (
                <TableRow key={r.n}>
                  <TableCell>{r.n}</TableCell>
                  <TableCell>{fmtDate(r.dueDate)}</TableCell>
                  <TableCell className="nums text-right font-medium">{fmtMoney(r.installment)}</TableCell>
                  <TableCell className="nums text-right max-md:hidden">{fmtMoney(r.principal)}</TableCell>
                  <TableCell className="nums text-right max-md:hidden">{fmtMoney(r.interest)}</TableCell>
                  <TableCell className="nums text-right">{fmtMoney(r.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Payments received */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Payments received ({loan.repayments.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loan.repayments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...loan.repayments]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{fmtDate(r.date)}</TableCell>
                      <TableCell className="nums text-right font-medium">{fmtMoney(r.amount)}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmAction === 'interest'}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Clear unpaid interest?"
        description={`The remaining interest of ${fmtMoney(interestDue)} will be waived — it is removed from the member's balance and reversed from interest income.`}
        confirmLabel="Clear interest"
        onConfirm={() => {
          waiveLoanInterest(loan.id, today)
          toast.success('Interest cleared')
          setConfirmAction(null)
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'penalty'}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Clear late penalty?"
        description={`The calculated late penalty of ${fmtMoney(penaltyDue)} will be waived and removed from the member's balance.`}
        confirmLabel="Clear penalty"
        onConfirm={() => {
          waiveLoanPenalty(loan.id)
          toast.success('Penalty cleared')
          setConfirmAction(null)
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'baddebt'}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Declare this loan a bad debt?"
        description={`The outstanding balance of ${fmtMoney(loanOutstanding(loan, db.obligations))} will be written off to Bad Debts expense. This cannot be undone.`}
        confirmLabel="Declare bad debt"
        destructive
        onConfirm={() => {
          declareBadDebt(loan.id, today)
          toast.success('Loan written off as a bad debt')
          setConfirmAction(null)
        }}
      />
    </div>
  )
}
