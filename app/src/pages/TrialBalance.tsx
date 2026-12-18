import { useMemo, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { trialBalance, type ReportBasis } from '@/lib/reports'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'

export default function TrialBalance() {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [basis, setBasis] = useState<ReportBasis>('accrual')
  const asOf = range.to || undefined

  const { rows, totalDebit, totalCredit } = useMemo(
    () => trialBalance(db.accounts, db.journal, asOf, basis),
    [db.accounts, db.journal, asOf, basis],
  )
  const balanced = Math.abs(totalDebit - totalCredit) < 0.005
  const periodLabel = `${describeRange('asOf', range)} · ${basis === 'cash' ? 'Cash basis' : 'Accrual basis'}`
  const subtitle = `${db.settings.general.orgName} — Trial Balance · ${periodLabel}`

  const tableRows: ReportTableRow[] = [
    ...rows.map(({ account: a, depth, debit, credit }) => ({
      key: a.id,
      depth,
      cells: [
        { text: a.name },
        { text: debit ? fmtMoney(debit) : '', right: true },
        { text: credit ? fmtMoney(credit) : '', right: true },
      ],
    })),
    {
      key: 'totals',
      kind: 'grand',
      cells: [
        { text: 'TOTAL' },
        { text: fmtMoney(totalDebit), right: true },
        { text: fmtMoney(totalCredit), right: true },
      ],
    },
  ]

  const exportRows = rows.map(({ account: a, depth, debit, credit }) => [
    `${depth > 0 ? '  ' : ''}${a.name}`,
    debit ? debit.toFixed(2) : '',
    credit ? credit.toFixed(2) : '',
  ])
  const head = ['Account', 'Debit', 'Credit']

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Trial Balance"
        description="Debit and credit balances of every account. Debits must equal credits."
        action={
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              balanced ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'
            }`}
          >
            {balanced ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
            {balanced ? 'Balanced' : 'Out of balance'}
          </span>
        }
      />
      <ReportToolbar
        mode="asOf"
        range={range}
        onRange={setRange}
        basis={basis}
        onBasis={setBasis}
        onExportCsv={() =>
          downloadCsv(`trial-balance-${dateSlug()}.csv`, head, [
            ...exportRows,
            ['TOTAL', totalDebit.toFixed(2), totalCredit.toFixed(2)],
          ])
        }
        onExportPdf={() =>
          downloadPdf('Trial Balance', subtitle, `trial-balance-${dateSlug()}.pdf`, head, [
            ...exportRows.map((cells) => ({ cells })),
            {
              cells: ['TOTAL', totalDebit.toFixed(2), totalCredit.toFixed(2)],
              bold: true,
              shaded: true,
            },
          ])
        }
      />

      {/* QBO-style centered report header */}
      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">Trial Balance</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      <ReportTable
        head={[{ text: 'Account' }, { text: 'Debit', right: true }, { text: 'Credit', right: true }]}
        rows={tableRows}
      />
    </div>
  )
}
