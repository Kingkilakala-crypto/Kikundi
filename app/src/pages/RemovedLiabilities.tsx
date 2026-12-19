import { useMemo } from 'react'
import { useStore } from '@/lib/store'
import { fmtDate, fmtMoney } from '@/lib/format'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import type { LiabilityRemoval } from '@/types'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'

const removalTypeLabel: Record<LiabilityRemoval['kind'], string> = {
  saving: 'Monthly saving',
  contribution: 'Contribution',
  fine: 'Fine',
  penalty: 'Penalty',
  interest: 'Loan interest',
  loan: 'Loan balance',
  other: 'Other',
  latefine: 'Late fine',
}

export default function RemovedLiabilities() {
  const { db } = useStore()
  const removals = useMemo(
    () => [...db.liabilityRemovals].sort((a, b) => b.removedAt.localeCompare(a.removedAt)),
    [db.liabilityRemovals],
  )
  const total = removals.reduce((sum, item) => sum + item.amount, 0)
  const subtitle = `${db.settings.general.orgName} — ${removals.length} liability removals`
  const head = ['Removed', 'Member', 'Type', 'Liability', 'Period', 'Amount (TZS)', 'Reason']
  const exportRows = removals.map((item) => [
    fmtDate(item.removedAt),
    item.memberName,
    removalTypeLabel[item.kind],
    item.label,
    item.period,
    item.amount.toFixed(2),
    item.reason,
  ])
  const rows: ReportTableRow[] = [
    ...removals.map((item) => ({
      key: item.id,
      cells: [
        { text: fmtDate(item.removedAt) },
        { text: item.memberName },
        { text: removalTypeLabel[item.kind] },
        { text: item.label },
        { text: item.period },
        { text: fmtMoney(item.amount), right: true },
        { text: item.reason },
      ],
    })),
    {
      key: 'total',
      kind: 'grand',
      cells: [
        { text: 'TOTAL' },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: fmtMoney(total), right: true },
        { text: '' },
      ],
    },
  ]

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Removed Liabilities Report"
        description="Audit history of liabilities and late fines removed from member balances, with the reason for each removal."
        action={
          <ExportMenu
            onExcel={() =>
              downloadCsv(`removed-liabilities-${dateSlug()}.csv`, head, exportRows)
            }
            onPdf={() =>
              downloadPdf(
                'Removed Liabilities Report',
                subtitle,
                `removed-liabilities-${dateSlug()}.pdf`,
                head,
                [
                  ...exportRows.map((cells) => ({ cells })),
                  {
                    cells: ['TOTAL', '', '', '', '', total.toFixed(2), ''],
                    bold: true,
                    shaded: true,
                  },
                ],
              )
            }
            onPrint={() => window.print()}
          />
        }
      />
      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">Removed Liabilities Report</p>
        <p className="text-xs text-muted-foreground">{removals.length} removals</p>
      </div>
      {removals.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No liabilities have been removed.
        </p>
      ) : (
        <ReportTable
          head={head.map((text, index) => ({ text, right: index === 5 }))}
          rows={rows}
        />
      )}
    </div>
  )
}
