import { useMemo, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { balanceSheet, type ReportBasis, type ReportSection } from '@/lib/reports'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'

function sectionToRows(s: ReportSection, summary: boolean): ReportTableRow[] {
  if (summary) {
    return [
      {
        key: `${s.key}-sum`,
        cells: [{ text: s.title }, { text: fmtMoney(s.total), right: true }],
      },
    ]
  }
  return [
    { key: `${s.key}-head`, kind: 'section', cells: [{ text: s.title }, { text: '' }] },
    ...s.rows.map((r) => ({
      key: r.key,
      depth: r.depth,
      cells: [{ text: r.label }, { text: r.amount === null ? '' : fmtMoney(r.amount), right: true }],
    })),
    {
      key: `${s.key}-total`,
      kind: 'total',
      cells: [{ text: s.totalLabel }, { text: fmtMoney(s.total), right: true }],
    },
  ]
}

function sectionToExport(s: ReportSection, summary: boolean): (string | number)[][] {
  if (summary) return [[s.title, s.total.toFixed(2)]]
  return [
    [s.title.toUpperCase(), ''],
    ...s.rows.map((r) => [`${r.depth > 0 ? '  ' : ''}${r.label}`, r.amount === null ? '' : r.amount.toFixed(2)]),
    [s.totalLabel.toUpperCase(), s.total.toFixed(2)],
    ['', ''],
  ]
}

export default function BalanceSheet({ variant = 'detail' }: { variant?: 'detail' | 'summary' }) {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [basis, setBasis] = useState<ReportBasis>('accrual')
  const summary = variant === 'summary'
  const asOf = range.to || undefined

  const { assets, liabilities, equity, totalLiabEquity } = useMemo(
    () => balanceSheet(db.accounts, db.journal, asOf, basis),
    [db.accounts, db.journal, asOf, basis],
  )
  const balances = Math.abs(assets.total - totalLiabEquity) < 0.005
  const title = summary ? 'Balance Sheet Summary' : 'Balance Sheet'
  const periodLabel = `${describeRange('asOf', range)} · ${basis === 'cash' ? 'Cash basis' : 'Accrual basis'}`
  const subtitle = `${db.settings.general.orgName} — ${title} · ${periodLabel}`

  const tableRows: ReportTableRow[] = [
    ...sectionToRows(assets, summary),
    ...sectionToRows(liabilities, summary),
    ...sectionToRows(equity, summary),
    {
      key: 'grand',
      kind: 'grand',
      cells: [
        { text: 'TOTAL LIABILITIES AND EQUITY' },
        { text: fmtMoney(totalLiabEquity), right: true },
      ],
    },
  ]

  const exportRows = [
    ...sectionToExport(assets, summary),
    ...sectionToExport(liabilities, summary),
    ...sectionToExport(equity, summary),
  ]
  const head = ['Account', `Balance (${range.to || 'today'})`]

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title={title}
        description={
          summary
            ? 'Section totals only — assets, liabilities and equity at a glance.'
            : 'Assets = Liabilities + Equity, per accounting standards.'
        }
        action={
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              balances ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'
            }`}
          >
            {balances ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
            {balances ? 'Balanced' : 'Out of balance'}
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
          downloadCsv(`balance-sheet-${dateSlug()}.csv`, head, [
            ...exportRows,
            ['TOTAL LIABILITIES AND EQUITY', totalLiabEquity.toFixed(2)],
          ])
        }
        onExportPdf={() =>
          downloadPdf(title, subtitle, `balance-sheet-${dateSlug()}.pdf`, head, [
            ...exportRows.map((cells) => ({
              cells,
              bold: String(cells[0]).toUpperCase() === String(cells[0]) && String(cells[0]).length > 0,
            })),
            {
              cells: ['TOTAL LIABILITIES AND EQUITY', totalLiabEquity.toFixed(2)],
              bold: true,
              shaded: true,
            },
          ])
        }
      />

      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      <ReportTable
        head={[{ text: 'Account' }, { text: 'Balance', right: true }]}
        rows={tableRows}
      />
    </div>
  )
}
