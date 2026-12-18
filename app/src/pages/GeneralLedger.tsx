import { useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import { fmtDate, fmtMoney } from '@/lib/format'
import { generalLedger, type ReportBasis } from '@/lib/reports'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import ReportToolbar, { describeRange, type DateRange } from '@/components/ReportToolbar'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const HEAD = ['Date', 'Reference', 'Memo', 'Debit', 'Credit', 'Balance']

export default function GeneralLedger() {
  const { db } = useStore()
  const [range, setRange] = useState<DateRange>({ from: '', to: '' })
  const [accountId, setAccountId] = useState('all')
  const [basis, setBasis] = useState<ReportBasis>('accrual')

  const blocks = useMemo(
    () =>
      generalLedger(db.accounts, db.journal, range.from || undefined, range.to || undefined, accountId, basis),
    [db.accounts, db.journal, range.from, range.to, accountId, basis],
  )
  const periodLabel = `${describeRange('range', range)} · ${basis === 'cash' ? 'Cash basis' : 'Accrual basis'}`
  const subtitle = `${db.settings.general.orgName} — General Ledger · ${periodLabel}`

  const accountOptions = [...db.accounts].sort((a, b) => a.name.localeCompare(b.name))

  const tableRows: ReportTableRow[] = blocks.flatMap((b) => [
    {
      key: `${b.account.id}-head`,
      kind: 'section',
      cells: [
        { text: `${b.account.name} — ${b.account.type}` },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: 'Opening', right: true },
        { text: fmtMoney(b.opening), right: true },
      ],
    },
    ...b.lines.map((l, i) => ({
      key: `${b.account.id}-${i}`,
      cells: [
        { text: fmtDate(l.date) },
        { text: l.reference },
        { text: l.memo },
        { text: l.debit ? fmtMoney(l.debit) : '', right: true },
        { text: l.credit ? fmtMoney(l.credit) : '', right: true },
        { text: fmtMoney(l.balance), right: true },
      ],
    })),
    {
      key: `${b.account.id}-total`,
      kind: 'total',
      cells: [
        { text: `Closing balance — ${b.account.name}` },
        { text: '' },
        { text: '' },
        { text: fmtMoney(b.totalDebit), right: true },
        { text: fmtMoney(b.totalCredit), right: true },
        { text: fmtMoney(b.closing), right: true },
      ],
    },
  ])

  const exportRows = blocks.flatMap((b) => [
    [`${b.account.name} (${b.account.type}) — opening balance`, '', '', '', '', b.opening.toFixed(2)],
    ...b.lines.map((l): (string | number)[] => [
      l.date,
      l.reference,
      l.memo,
      l.debit ? l.debit.toFixed(2) : '',
      l.credit ? l.credit.toFixed(2) : '',
      l.balance.toFixed(2),
    ]),
    [
      `Closing balance — ${b.account.name}`,
      '',
      '',
      b.totalDebit.toFixed(2),
      b.totalCredit.toFixed(2),
      b.closing.toFixed(2),
    ],
    ['', '', '', '', '', ''],
  ])

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="General Ledger"
        description="Every journal line per account, with opening, running and closing balances."
      />
      <ReportToolbar
        mode="range"
        range={range}
        onRange={setRange}
        basis={basis}
        onBasis={setBasis}
        onExportCsv={() => downloadCsv(`general-ledger-${dateSlug()}.csv`, HEAD, exportRows)}
        onExportPdf={() =>
          downloadPdf(
            'General Ledger',
            subtitle,
            `general-ledger-${dateSlug()}.pdf`,
            HEAD,
            exportRows.map((cells) => ({
              cells,
              bold:
                String(cells[0]).includes('opening balance') || String(cells[0]).startsWith('Closing'),
            })),
          )
        }
        extra={
          <div className="space-y-1">
            <Label className="text-xs">Account</Label>
            <Select value={accountId} onValueChange={(v) => v && setAccountId(v)}>
              <SelectTrigger className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                {accountOptions.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />
      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">General Ledger</p>
        <p className="text-xs text-muted-foreground">{periodLabel}</p>
      </div>

      <ReportTable
        head={[
          { text: 'Date' },
          { text: 'Reference' },
          { text: 'Memo' },
          { text: 'Debit', right: true },
          { text: 'Credit', right: true },
          { text: 'Balance', right: true },
        ]}
        rows={tableRows}
      />
    </div>
  )
}
