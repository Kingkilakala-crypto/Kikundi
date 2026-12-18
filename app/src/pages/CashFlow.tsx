import { useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { cashFlow, type CashFlowSection, type ReportBasis } from '@/lib/reports'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'

function sectionToRows(s: CashFlowSection, summary: boolean): ReportTableRow[] {
  if (summary) {
    return [
      {
        key: `${s.key}-sum`,
        cells: [{ text: `Net cash from ${s.title.toLowerCase()}` }, { text: fmtMoney(s.total), right: true }],
      },
    ]
  }
  return [
    { key: `${s.key}-head`, kind: 'section', cells: [{ text: s.title }, { text: '' }] },
    ...s.lines.map((l) => ({
      key: l.key,
      cells: [{ text: l.label }, { text: fmtMoney(l.amount), right: true }],
    })),
    {
      key: `${s.key}-total`,
      kind: 'total',
      cells: [{ text: `Net cash from ${s.title.toLowerCase()}` }, { text: fmtMoney(s.total), right: true }],
    },
  ]
}

function sectionToExport(s: CashFlowSection, summary: boolean): (string | number)[][] {
  if (summary) return [[`Net cash from ${s.title.toLowerCase()}`, s.total.toFixed(2)]]
  return [
    [s.title.toUpperCase(), ''],
    ...s.lines.map((l) => [l.label, l.amount.toFixed(2)]),
    [`Net cash from ${s.title.toLowerCase()}`.toUpperCase(), s.total.toFixed(2)],
    ['', ''],
  ]
}

export default function CashFlow({ variant = 'detail' }: { variant?: 'detail' | 'summary' }) {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [basis, setBasis] = useState<ReportBasis>('accrual')
  const summary = variant === 'summary'

  const { operating, investing, financing, netChange, beginning, ending } = useMemo(
    () => cashFlow(db.accounts, db.journal, range.from || undefined, range.to || undefined, basis),
    [db.accounts, db.journal, range.from, range.to, basis],
  )
  const title = summary ? 'Cash Flow Summary' : 'Statement of Cash Flow'
  const periodLabel = `${describeRange('range', range)} · ${basis === 'cash' ? 'Cash basis' : 'Accrual basis'}`
  const subtitle = `${db.settings.general.orgName} — ${title} · ${periodLabel}`

  const tableRows: ReportTableRow[] = [
    ...sectionToRows(operating, summary),
    ...sectionToRows(investing, summary),
    ...sectionToRows(financing, summary),
    {
      key: 'net-change',
      kind: 'total',
      cells: [{ text: 'NET CHANGE IN CASH' }, { text: fmtMoney(netChange), right: true }],
    },
    {
      key: 'beginning',
      cells: [{ text: 'Cash at beginning of period' }, { text: fmtMoney(beginning), right: true }],
    },
    {
      key: 'ending',
      kind: 'grand',
      cells: [{ text: 'CASH AT END OF PERIOD' }, { text: fmtMoney(ending), right: true }],
    },
  ]

  const exportRows = [
    ...sectionToExport(operating, summary),
    ...sectionToExport(investing, summary),
    ...sectionToExport(financing, summary),
    ['NET CHANGE IN CASH', netChange.toFixed(2)],
    ['Cash at beginning of period', beginning.toFixed(2)],
    ['CASH AT END OF PERIOD', ending.toFixed(2)],
  ]
  const head = ['Item', 'Amount']

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title={title}
        description={
          summary
            ? 'Operating, investing and financing totals at a glance.'
            : 'Operating, investing and financing cash movements (indirect method).'
        }
      />
      <ReportToolbar
        mode="range"
        range={range}
        onRange={setRange}
        basis={basis}
        onBasis={setBasis}
        onExportCsv={() => downloadCsv(`cash-flow-${dateSlug()}.csv`, head, exportRows)}
        onExportPdf={() =>
          downloadPdf(
            title,
            subtitle,
            `cash-flow-${dateSlug()}.pdf`,
            head,
            exportRows.map((cells) => ({
              cells,
              bold: String(cells[0]).toUpperCase() === String(cells[0]) && String(cells[0]).length > 0,
            })),
          )
        }
      />

      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      <ReportTable head={[{ text: 'Item' }, { text: 'Amount', right: true }]} rows={tableRows} />
    </div>
  )
}
