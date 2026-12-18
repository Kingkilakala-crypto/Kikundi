import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { ChevronRight, Wallet } from 'lucide-react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { loanOutstanding } from '@/lib/loan'
import { memberObligationsDue } from '@/lib/obligations'
import { todayISO } from '@/lib/format'
import type { Obligation } from '@/types'
import { Badge } from '@/components/ui/badge'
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
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'

export interface MemberBalance {
  memberId: string
  name: string
  active: boolean
  shareCount: number
  contributions: number // total value of shares bought
  loanPrincipal: number // disbursed principal
  loanInterest: number
  payments: number // loan payments received
  outstanding: number // loan balance still owed
}

export function computeMemberBalances(
  members: { id: string; name: string; active: boolean }[],
  shares: { memberId: string; shares: number; pricePerShare: number }[],
  loans: {
    memberId: string
    disbursedAt?: string
    principal: number
    monthlyRate: number
    termMonths: number
    repayments: { amount: number }[]
  }[],
  obligations: Obligation[] = [],
): MemberBalance[] {
  return members.map((m) => {
    const mShares = shares.filter((s) => s.memberId === m.id)
    const mLoans = loans.filter((l) => l.memberId === m.id && l.disbursedAt)
    return {
      memberId: m.id,
      name: m.name,
      active: m.active,
      shareCount: mShares.reduce((s, x) => s + x.shares, 0),
      contributions: mShares.reduce((s, x) => s + x.shares * x.pricePerShare, 0),
      loanPrincipal: mLoans.reduce((s, l) => s + l.principal, 0),
      loanInterest: mLoans.reduce(
        (s, l) => s + l.principal * (l.monthlyRate / 100) * l.termMonths,
        0,
      ),
      payments: mLoans.reduce((s, l) => s + l.repayments.reduce((a, r) => a + r.amount, 0), 0),
      outstanding: mLoans.reduce((s, l) => s + loanOutstanding(l as never, obligations), 0),
    }
  })
}

export default function MemberBalances() {
  const { db } = useStore()
  const navigate = useNavigate()

  const rows = useMemo(
    () => computeMemberBalances(db.members, db.shares, db.loans, db.obligations),
    [db.members, db.shares, db.loans, db.obligations],
  )

  const totals = useMemo(
    () => ({
      contributions: rows.reduce((s, r) => s + r.contributions, 0),
      principal: rows.reduce((s, r) => s + r.loanPrincipal, 0),
      payments: rows.reduce((s, r) => s + r.payments, 0),
      outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
    }),
    [rows],
  )

  const micro = db.settings.microfinance
  const today = todayISO()
  const obligationsDueOf = (memberId: string) =>
    memberObligationsDue(db.obligations, memberId, micro, today)

  // ---- export ----
  const exportHead = ['Member', 'Shares', 'Contributions (TZS)', 'Loans disbursed (TZS)', 'Payments (TZS)', 'Loan balance (TZS)']
  const exportRows = () =>
    rows.map((r) => [r.name, r.shareCount, r.contributions, r.loanPrincipal, r.payments, r.outstanding])
  const exportCsv = () => downloadCsv(`member-balances-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Member Balances`,
      `${rows.length} members`,
      `member-balances-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  return (
    <div>
      <PageHeader
        title="Member Balance"
        description="Every member's position at a glance — select a member to open their full account statement."
        action={<ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />}
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<Wallet className="size-6" />}
          title="No members yet"
          hint="Register members to start tracking their balances."
        />
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total contributions (shares)</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(totals.contributions)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total loans disbursed</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(totals.principal)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total payments received</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(totals.payments)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total loan balance outstanding</p>
                <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(totals.outstanding)}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-right">Shares</TableHead>
                    <TableHead className="text-right">Contributions</TableHead>
                    <TableHead className="text-right">Loans disbursed</TableHead>
                    <TableHead className="text-right">Payments</TableHead>
                    <TableHead className="text-right">Loan balance</TableHead>
                    <TableHead className="text-right">Obligations due</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow
                      key={r.memberId}
                      className="cursor-pointer"
                      onClick={() => navigate(`/manager/balances/${r.memberId}`)}
                    >
                      <TableCell className="font-medium">
                        {r.name}
                        {!r.active && (
                          <Badge variant="outline" className="ml-2 text-muted-foreground">
                            inactive
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="nums text-right">{r.shareCount}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(r.contributions)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(r.loanPrincipal)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(r.payments)}</TableCell>
                      <TableCell className="nums text-right font-semibold">
                        {fmtMoney(r.outstanding)}
                      </TableCell>
                      <TableCell className="nums text-right">
                        {(() => {
                          const due = obligationsDueOf(r.memberId)
                          return due > 0 ? (
                            <span className="font-semibold text-red-600">{fmtMoney(due)}</span>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )
                        })()}
                      </TableCell>
                      <TableCell className="text-right">
                        <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
