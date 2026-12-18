import { useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import { fmtDate, fmtMoney } from '@/lib/format'
import { loanInterest } from '@/lib/loan'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'
import type { ReportBasis } from '@/lib/reports'

export default function BadDebts() {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [basis, setBasis] = useState<ReportBasis>('accrual')

  const memberName = (id: string) => db.members.find((m) => m.id === id)?.name ?? 'Unknown'

  const rows = useMemo(() => {
    return db.loans
      .filter((l) => {
        if (!l.badDebtAt) return false
        if (range.from && l.badDebtAt < range.from) return false
        if (range.to && l.badDebtAt > range.to) return false
        return true
      })
      .map((l) => {
        // the write-off JV carries the exact amount written off
        const jv = db.journal.find((e) => e.refKind === 'bad-debt' && e.refId === l.id)
        const writtenOff = jv
          ? jv.lines.reduce((s, x) => s + x.debit, 0)
          : l.principal + loanInterest(l) - l.repayments.reduce((s, r) => s + r.amount, 0)
        const repaid = l.repayments.reduce((s, r) => s + r.amount, 0)
        return {
          id: l.id,
          member: memberName(l.memberId),
          purpose: l.purpose || 'General loan',
          disbursedAt: l.disbursedAt ?? '',
          principal: l.principal,
          interest: loanInterest(l),
          repaid,
          writtenOff,
          badDebtAt: l.badDebtAt!,
        }
      })
      .sort((a, b) => b.badDebtAt.localeCompare(a.badDebtAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.loans, db.journal, db.members, range.from, range.to])

  const totals = useMemo(
    () =>
      rows.reduce(
        (t, r) => ({
          principal: t.principal + r.principal,
          interest: t.interest + r.interest,
          repaid: t.repaid + r.repaid,
          writtenOff: t.writtenOff + r.writtenOff,
        }),
        { principal: 0, interest: 0, repaid: 0, writtenOff: 0 },
      ),
    [rows],
  )

  const periodLabel = describeRange('range', range)
  const subtitle = `${db.settings.general.orgName} — Bad Debts Report · ${periodLabel}`

  const tableRows: ReportTableRow[] = [
    ...rows.map((r) => ({
      key: r.id,
      cells: [
        { text: fmtDate(r.badDebtAt) },
        { text: r.member },
        { text: r.purpose },
        { text: r.disbursedAt ? fmtDate(r.disbursedAt) : '—' },
        { text: fmtMoney(r.principal), right: true },
        { text: fmtMoney(r.interest), right: true },
        { text: fmtMoney(r.repaid), right: true },
        { text: fmtMoney(r.writtenOff), right: true },
      ],
    })),
    {
      key: 'totals',
      kind: 'grand',
      cells: [
        { text: 'TOTAL' },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: fmtMoney(totals.principal), right: true },
        { text: fmtMoney(totals.interest), right: true },
        { text: fmtMoney(totals.repaid), right: true },
        { text: fmtMoney(totals.writtenOff), right: true },
      ],
    },
  ]

  const head = [
    'Written off',
    'Member',
    'Loan purpose',
    'Disbursed',
    'Principal (TZS)',
    'Interest (TZS)',
    'Repaid (TZS)',
    'Written off (TZS)',
  ]
  const exportRows = rows.map((r) => [
    fmtDate(r.badDebtAt),
    r.member,
    r.purpose,
    r.disbursedAt ? fmtDate(r.disbursedAt) : '',
    r.principal.toFixed(2),
    r.interest.toFixed(2),
    r.repaid.toFixed(2),
    r.writtenOff.toFixed(2),
  ])
  const exportTotals = [
    'TOTAL',
    '',
    '',
    '',
    totals.principal.toFixed(2),
    totals.interest.toFixed(2),
    totals.repaid.toFixed(2),
    totals.writtenOff.toFixed(2),
  ]

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Bad Debts Report"
        description="Loans written off as uncollectible, with the amount expensed to Bad Debts."
      />
      <ReportToolbar
        mode="range"
        range={range}
        onRange={setRange}
        basis={basis}
        onBasis={setBasis}
        onExportCsv={() =>
          downloadCsv(`bad-debts-${dateSlug()}.csv`, head, [...exportRows, exportTotals])
        }
        onExportPdf={() =>
          downloadPdf('Bad Debts Report', subtitle, `bad-debts-${dateSlug()}.pdf`, head, [
            ...exportRows.map((cells) => ({ cells })),
            { cells: exportTotals, bold: true, shaded: true },
          ])
        }
      />

      {/* QBO-style centered report header */}
      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">Bad Debts Report</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No bad debts in this period. Write off a loan from its structure page (Loan Application →
          View → Declare bad debt).
        </p>
      ) : (
        <ReportTable
          head={[
            { text: 'Written off' },
            { text: 'Member' },
            { text: 'Loan purpose' },
            { text: 'Disbursed' },
            { text: 'Principal', right: true },
            { text: 'Interest', right: true },
            { text: 'Repaid', right: true },
            { text: 'Written off', right: true },
          ]}
          rows={tableRows}
        />
      )}
    </div>
  )
}
