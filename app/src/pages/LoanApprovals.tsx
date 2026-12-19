import { Check, ClipboardCheck, Hourglass, X } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney } from '@/lib/format'
import {
  guarantorsDecided,
  loanInterest,
  loanTotalDue,
  specialLoanConsentDecided,
  specialLoanMembersAccepted,
} from '@/lib/loan'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { EmptyState, PageHeader } from '@/components/common'

export default function LoanApprovals() {
  const { db, approveLoan, rejectLoan } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'
  const memberSavings = (id: string) =>
    db.shares.filter((s) => s.memberId === id).reduce((sum, s) => sum + s.shares * s.pricePerShare, 0)

  // applications reach this queue only after every guarantor has accepted
  const pending = db.loans.filter(
    (l) =>
      l.approval === 'pending' &&
      guarantorsDecided(l) &&
      specialLoanMembersAccepted(l),
  )
  const waitingForMembers = db.loans.filter(
    (l) => l.approval === 'pending' && !specialLoanConsentDecided(l),
  )
  const waitingForGuarantors = db.loans.filter(
    (l) =>
      l.approval === 'pending' &&
      specialLoanMembersAccepted(l) &&
      !guarantorsDecided(l),
  )

  return (
    <div>
      <PageHeader
        title="Loan Approval"
        description="Review loan applications submitted by members and approve or reject them."
      />

      {waitingForMembers.length > 0 && (
        <Card className="mb-6 border-orange-500/40 bg-orange-500/5">
          <CardContent className="pt-6">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-orange-600">
              <Hourglass className="size-4" /> Waiting for 60% member consent (
              {waitingForMembers.length})
            </h2>
            <ul className="space-y-3">
              {waitingForMembers.map((l) => (
                <li key={l.id} className="space-y-1.5 text-sm">
                  <div className="font-medium">
                    {memberName(l.memberId)} · {l.purpose || 'General loan'} ·{' '}
                    <span className="nums">{fmtMoney(l.principal)}</span>
                  </div>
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
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              A special loan enters this approval queue after at least 60% of active members accept.
              It is rejected before approval if 60% reject it.
            </p>
          </CardContent>
        </Card>
      )}

      {waitingForGuarantors.length > 0 && (
        <Card className="mb-6">
          <CardContent className="pt-6">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <Hourglass className="size-4 text-purple-600" /> Waiting for guarantors (
              {waitingForGuarantors.length})
            </h2>
            <ul className="space-y-3">
              {waitingForGuarantors.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{memberName(l.memberId)}</span>
                  <span className="text-muted-foreground">
                    {l.purpose || 'General loan'} ·{' '}
                    <span className="nums">{fmtMoney(l.principal)}</span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {(l.guarantorIds ?? []).map((g) => {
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
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              These applications move to the approval queue below once every guarantor has logged
              in and accepted. If a guarantor refuses, the application is rejected.
            </p>
          </CardContent>
        </Card>
      )}

      {pending.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="size-6" />}
          title="No applications waiting"
          hint="When a member submits a loan application — and its guarantors have accepted — it will appear here for approval."
        />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Purpose</TableHead>
                  <TableHead>Applied</TableHead>
                  <TableHead className="text-right">Principal</TableHead>
                  <TableHead className="text-right">Interest</TableHead>
                  <TableHead className="text-right">Total due</TableHead>
                  <TableHead className="text-right">Member savings</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pending.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{memberName(l.memberId)}</TableCell>
                    <TableCell>{l.purpose || 'General loan'}</TableCell>
                    <TableCell>{fmtDate(l.issuedAt)}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(l.principal)}</TableCell>
                    <TableCell className="nums text-right">
                      {fmtMoney(loanInterest(l))}
                      <span className="block text-xs text-muted-foreground">
                        {l.monthlyRate}% × {l.termMonths} mo
                      </span>
                    </TableCell>
                    <TableCell className="nums text-right">{fmtMoney(loanTotalDue(l))}</TableCell>
                    <TableCell className="nums text-right">
                      {fmtMoney(memberSavings(l.memberId))}
                    </TableCell>
                    <TableCell className="text-right">
                      {full ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            onClick={() => {
                              approveLoan(l.id)
                              toast.success(`Loan approved for ${memberName(l.memberId)}`)
                            }}
                          >
                            <Check className="size-4" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              rejectLoan(l.id)
                              toast.success('Loan application rejected')
                            }}
                          >
                            <X className="size-4" /> Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">Waiting for decision</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
