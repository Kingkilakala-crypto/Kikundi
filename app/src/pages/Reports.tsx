import { useNavigate } from 'react-router'
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpenCheck,
  FileText,
  Landmark,
  Scale,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'
import { Card, CardContent } from '@/components/ui/card'

const summaryReports = [
  {
    to: '/reports/summary/income-statement',
    icon: TrendingUp,
    title: 'Profit and Loss Summary',
    description: 'Income, cost of sales and expenses as section totals — the quick P&L.',
  },
  {
    to: '/reports/summary/balance-sheet',
    icon: Landmark,
    title: 'Balance Sheet Summary',
    description: 'Assets, liabilities and equity as section totals at a point in time.',
  },
  {
    to: '/reports/summary/cash-flow',
    icon: Wallet,
    title: 'Cash Flow Summary',
    description: 'Operating, investing and financing totals at a glance.',
  },
]

const detailReports = [
  {
    to: '/reports/detail/trial-balance',
    icon: Scale,
    title: 'Trial Balance',
    description: 'Debit and credit totals for every account — proves the books balance.',
  },
  {
    to: '/reports/detail/balance-sheet',
    icon: Landmark,
    title: 'Balance Sheet',
    description: 'Assets, liabilities and equity account by account.',
  },
  {
    to: '/reports/detail/income-statement',
    icon: TrendingUp,
    title: 'Income Statement',
    description: 'Income minus expenses account by account (profit & loss detail).',
  },
  {
    to: '/reports/detail/general-ledger',
    icon: BookOpenCheck,
    title: 'General Ledger',
    description: 'Every transaction per account with running balances.',
  },
  {
    to: '/reports/detail/cash-flow',
    icon: Wallet,
    title: 'Statement of Cash Flow',
    description: 'Where cash came from and where it went (indirect method).',
  },
  {
    to: '/reports/detail/bad-debts',
    icon: AlertTriangle,
    title: 'Bad Debts',
    description: 'Loans written off as uncollectible, with amounts expensed to Bad Debts.',
  },
  {
    to: '/reports/detail/removed-liabilities',
    icon: FileText,
    title: 'Removed Liabilities',
    description: 'Liabilities and late fines removed from member balances, with removal reasons.',
  },
]

type ReportDef = (typeof detailReports)[number]

function ReportCard({ to, icon: Icon, title, description }: ReportDef) {
  const navigate = useNavigate()
  return (
    <Card
      role="link"
      tabIndex={0}
      onClick={() => navigate(to)}
      onKeyDown={(e) => e.key === 'Enter' && navigate(to)}
      className="cursor-pointer transition-shadow hover:shadow-md"
    >
      <CardContent className="flex items-start gap-4 pt-6">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
        <span>
          <span className="block font-bold">{title}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
        </span>
        <ArrowUpRight className="ml-auto size-4 shrink-0 text-muted-foreground/50" />
      </CardContent>
    </Card>
  )
}

export default function Reports({ variant }: { variant?: 'summary' | 'detail' }) {
  const groups: { title: string; reports: ReportDef[] }[] = []
  if (variant !== 'detail') groups.push({ title: 'Summary reports', reports: summaryReports })
  if (variant !== 'summary') groups.push({ title: 'Detail reports', reports: detailReports })

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title={
          variant === 'summary'
            ? 'Summary reports'
            : variant === 'detail'
              ? 'Detail reports'
              : 'Financial Reports'
        }
        description="Financial statements built from your chart of accounts and journal — full double-entry, QuickBooks-style, cash or accrual."
      />
      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.title}>
            {(variant === undefined || groups.length > 1) && (
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted-foreground">
                {g.title}
              </h2>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {g.reports.map((r) => (
                <ReportCard key={r.to} {...r} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
