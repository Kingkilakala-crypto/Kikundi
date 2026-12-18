import { useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { incomeStatement, type ReportBasis, type ReportSection } from '@/lib/reports'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'

function sectionToRows(s: ReportSection, summary: boolean): ReportTableRow[] {
  if (summary) {
    return [
      { key: `${s.key}-sum`, cells: [{ text: s.title }, { text: fmtMoney(s.total), right: true }] },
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

export default function IncomeStatement({ variant = 'detail' }: { variant?: 'detail' | 'summary' }) {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [basis, setBasis] = useState<ReportBasis>('accrual')
  const summary = variant === 'summary'

  const { income, cogs, expenses, otherIncome, otherExpense, grossProfit, netIncome } = useMemo(
    () =>
      incomeStatement(db.accounts, db.journal, range.from || undefined, range.to || undefined, basis),
    [db.accounts, db.journal, range.from, range.to, basis],
  )
  const title = summary ? 'Profit and Loss Summary' : 'Income Statement (Profit & Loss)'
  const periodLabel = `${describeRange('range', range)} · ${basis === 'cash' ? 'Cash basis' : 'Accrual basis'}`
  const subtitle = `${db.settings.general.orgName} — ${title} · ${periodLabel}`

  const tableRows: ReportTableRow[] = [
    ...sectionToRows(income, summary),
    ...sectionToRows(cogs, summary),
    {
      key: 'gross',
      kind: 'total',
      cells: [{ text: 'GROSS PROFIT' }, { text: fmtMoney(grossProfit), right: true }],
    },
    ...sectionToRows(expenses, summary),
    ...sectionToRows(otherIncome, summary),
    ...sectionToRows(otherExpense, summary),
    {
      key: 'net',
      kind: 'grand',
      cells: [{ text: 'NET INCOME' }, { text: fmtMoney(netIncome), right: true }],
    },
  ]

  const exportRows = [
    ...sectionToExport(income, summary),
    ...sectionToExport(cogs, summary),
    ['GROSS PROFIT', grossProfit.toFixed(2)],
    ['', ''],
    ...sectionToExport(expenses, summary),
    ...sectionToExport(otherIncome, summary),
    ...sectionToExport(otherExpense, summary),
  ]
  const head = ['Account', 'Amount']

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title={title}
        description={
          summary
            ? 'Section totals only — the profit & loss at a glance.'
            : 'Income minus expenses for the period — the profit & loss report.'
        }
      />
      <ReportToolbar
        mode="range"
        range={range}
        onRange={setRange}
        basis={basis}
        onBasis={setBasis}
        onExportCsv={() =>
          downloadCsv(`income-statement-${dateSlug()}.csv`, head, [
            ...exportRows,
            ['NET INCOME', netIncome.toFixed(2)],
          ])
        }
        onExportPdf={() =>
          downloadPdf(title, subtitle, `income-statement-${dateSlug()}.pdf`, head, [
            ...exportRows.map((cells) => ({
              cells,
              bold: String(cells[0]).toUpperCase() === String(cells[0]) && String(cells[0]).length > 0,
            })),
            { cells: ['NET INCOME', netIncome.toFixed(2)], bold: true, shaded: true },
          ])
        }
      />

      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      <ReportTable head={[{ text: 'Account' }, { text: 'Amount', right: true }]} rows={tableRows} />
    </div>
  )
}
