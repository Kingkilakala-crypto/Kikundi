import { useMemo } from 'react'
import { Link } from 'react-router'
import { Check, ShieldCheck, Users, PieChart, Banknote, Wallet, ArrowUpRight, Sprout, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney } from '@/lib/format'
import { loanOutstanding, loanStatus, specialLoanMembersAccepted } from '@/lib/loan'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EmptyState, PageHeader } from '@/components/common'

export default function Dashboard() {
  const { db, loadDemo, respondGuarantor, respondSpecialLoan } = useStore()
  const { role, memberId: authMemberId } = useAuth()
  const full = isElevated(role)

  // loan applications asking the logged-in member to stand as guarantor
  const guarantorRequests = authMemberId
    ? db.loans.filter(
        (l) => l.approval === 'pending' && l.guarantorConsent?.[authMemberId] === 'pending',
      )
    : []
  const specialLoanRequests = authMemberId
    ? db.loans.filter(
        (l) =>
          l.approval === 'pending' &&
          l.specialLoan &&
          !specialLoanMembersAccepted(l) &&
          l.memberConsent?.[authMemberId] === 'pending',
      )
    : []
  const requesterName = (id: string) =>
    db.members.find((m) => m.id === id)?.name ?? 'Unknown'

  const stats = useMemo(() => {
    const shareCapital = db.shares.reduce((s, t) => s + t.shares * t.pricePerShare, 0)
    const outstanding = db.loans.reduce((s, l) => s + loanOutstanding(l, db.obligations), 0)
    const collected = db.loans.reduce(
      (s, l) => s + l.repayments.reduce((r, p) => r + p.amount, 0),
      0,
    )
    const activeLoans = db.loans.filter((l) => loanStatus(l, db.obligations) !== 'completed').length
    return { shareCapital, outstanding, collected, activeLoans }
  }, [db])

  const chartData = useMemo(
    () =>
      db.members.map((m) => ({
        name: m.name.split(' ')[0],
        shares: db.shares
          .filter((t) => t.memberId === m.id)
          .reduce((s, t) => s + t.shares * t.pricePerShare, 0),
        balance: db.loans
          .filter((l) => l.memberId === m.id)
          .reduce((s, l) => s + loanOutstanding(l, db.obligations), 0),
      })),
    [db],
  )

  const activity = useMemo(() => {
    const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'
    const items = [
      ...db.shares.map((t) => ({
        date: t.date,
        label: `${memberName(t.memberId)} bought ${t.shares} shares`,
        amount: t.shares * t.pricePerShare,
        kind: 'shares' as const,
      })),
      ...db.loans.flatMap((l) =>
        l.repayments.map((r) => ({
          date: r.date,
          label: `${memberName(l.memberId)} repaid a loan`,
          amount: r.amount,
          kind: 'repayment' as const,
        })),
      ),
      ...db.loans.map((l) => ({
        date: l.issuedAt,
        label: `Loan issued to ${memberName(l.memberId)}`,
        amount: l.principal,
        kind: 'loan' as const,
      })),
    ]
    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)
  }, [db])

  const isEmpty =
    db.members.length === 0 && db.loans.length === 0 && db.shares.length === 0

  if (isEmpty) {
    return (
      <div>
        <PageHeader title="Dashboard" description="Overview of your group's finances." />
        <EmptyState
          icon={<Sprout className="size-6" />}
          title="No records yet"
          hint="Start by adding members, then record share purchases and issue loans. Or load demo data to explore the system first."
          action={
            full ? (
              <div className="flex gap-3">
                <Button onClick={loadDemo}>Load demo data</Button>
                <Button variant="outline" asChild>
                  <Link to="/manager/members">Add a member</Link>
                </Button>
              </div>
            ) : undefined
          }
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Overview of your group's finances."
        action={
          full ? (
            <Button variant="outline" asChild>
              <Link to="/manager/applications">
                Issue a loan <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          ) : undefined
        }
      />

      {guarantorRequests.length > 0 && (
        <Card className="mb-6 border-purple-500/40 bg-purple-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-5 text-purple-600" /> Guarantor requests (
              {guarantorRequests.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              These members named you as a guarantor. If you accept, the application is sent for
              approval; if you refuse, it is rejected.
            </p>
            {guarantorRequests.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{requesterName(l.memberId)}</p>
                  <p className="text-xs text-muted-foreground">
                    {l.purpose || 'General loan'} ·{' '}
                    <span className="nums">{fmtMoney(l.principal)}</span> · {l.monthlyRate}% ×{' '}
                    {l.termMonths} months · applied {fmtDate(l.issuedAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      respondGuarantor(l.id, authMemberId!, true)
                      toast.success('You accepted to be a guarantor — the application now waits for approval')
                    }}
                  >
                    <Check className="size-4" /> Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      respondGuarantor(l.id, authMemberId!, false)
                      toast.success('You refused — the application has been rejected')
                    }}
                  >
                    <X className="size-4" /> Reject
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {specialLoanRequests.length > 0 && (
        <Card className="mb-6 border-orange-500/40 bg-orange-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-5 text-orange-600" /> Special loan member consent (
              {specialLoanRequests.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              These loan applications exceed the borrower's combined loan limit. At least 60% of
              active members must accept for approval; 60% rejection declines the application.
            </p>
            {specialLoanRequests.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{requesterName(l.memberId)}</p>
                  <p className="text-xs text-muted-foreground">
                    {l.purpose || 'General loan'} ·{' '}
                    <span className="nums">{fmtMoney(l.principal)}</span> · {l.monthlyRate}% ×{' '}
                    {l.termMonths} months · applied {fmtDate(l.issuedAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      respondSpecialLoan(l.id, authMemberId!, true)
                      toast.success('You accepted the special loan application')
                    }}
                  >
                    <Check className="size-4" /> Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      respondSpecialLoan(l.id, authMemberId!, false)
                      toast.success('You declined the special loan application')
                    }}
                  >
                    <X className="size-4" /> Decline
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 *:min-w-0">
        <StatCard
          icon={<Users className="size-5" />}
          label="Members"
          value={String(db.members.filter((m) => m.active).length)}
          sub={`${db.staff.filter((s) => s.active).length} staff on duty`}
        />
        <StatCard
          icon={<PieChart className="size-5" />}
          label="Share capital"
          value={fmtMoney(stats.shareCapital)}
          sub={`${db.shares.reduce((s, t) => s + t.shares, 0)} shares issued`}
        />
        <StatCard
          icon={<Banknote className="size-5" />}
          label="Loans outstanding"
          value={fmtMoney(stats.outstanding)}
          sub={`${stats.activeLoans} active loans`}
        />
        <StatCard
          icon={<Wallet className="size-5" />}
          label="Repayments collected"
          value={fmtMoney(stats.collected)}
          sub="principal + interest"
        />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-5 *:min-w-0">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Shares vs loan balance per member</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(150 12% 88%)" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={12}
                  tickFormatter={(v: number) =>
                    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${Math.round(v / 1000)}k`
                  }
                />
                <Tooltip
                  formatter={(value) => fmtMoney(Number(value))}
                  cursor={{ fill: 'hsl(150 15% 93%)' }}
                />
                <Bar dataKey="shares" name="Shares" fill="hsl(158 70% 24%)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="balance" name="Loan balance" fill="hsl(38 90% 50%)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {activity.map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.label}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(a.date)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge
                      variant={
                        a.kind === 'loan'
                          ? 'secondary'
                          : a.kind === 'repayment'
                            ? 'default'
                            : 'outline'
                      }
                    >
                      {a.kind === 'loan' ? 'loan' : a.kind}
                    </Badge>
                    <span className="nums font-semibold">{fmtMoney(a.amount)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function StatCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode
  label: string
  value: string
  sub: string
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <span className="text-primary">{icon}</span>
        </div>
        <p className="nums mt-2 truncate text-2xl font-extrabold tracking-tight">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  )
}
