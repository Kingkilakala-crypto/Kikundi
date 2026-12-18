import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeft, Pencil } from 'lucide-react'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney } from '@/lib/format'
import { accountBalance, isCreditNormal } from '@/lib/accounting'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import { ExportMenu } from '@/components/ExportMenu'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import AccountingTabs from '@/components/AccountingTabs'

export default function AccountView() {
  const { id } = useParams()
  const { db } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const navigate = useNavigate()

  const account = db.accounts.find((a) => a.id === id)

  const transactions = useMemo(() => {
    if (!account) return []
    const rows: Array<{
      entryId: string
      date: string
      reference: string
      memo: string
      debit: number
      credit: number
    }> = []
    for (const entry of db.journal) {
      for (const line of entry.lines) {
        if (line.accountId === account.id) {
          rows.push({
            entryId: entry.id,
            date: entry.date,
            reference: entry.reference,
            memo: entry.memo,
            debit: line.debit,
            credit: line.credit,
          })
        }
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date))
  }, [account, db.journal])

  if (!account) {
    return (
      <div>
        <AccountingTabs />
        <p className="py-16 text-center text-muted-foreground">Account not found.</p>
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => navigate('/accounts')}>
            <ArrowLeft className="size-4" /> Back to Chart of Accounts
          </Button>
        </div>
      </div>
    )
  }

  const balance = accountBalance(account, db.journal)

  // ---- export ----
  const exportHead = ['Date', 'Reference', 'Memo', 'Debit (TZS)', 'Credit (TZS)']
  const exportRows = () =>
    transactions.map((t) => [
      fmtDate(t.date), t.reference || '—', t.memo || '—', t.debit > 0 ? t.debit : '', t.credit > 0 ? t.credit : '',
    ])
  const exportCsv = () =>
    downloadCsv(`account-${account.name.replace(/\s+/g, '-')}-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — ${account.name}`,
      `${account.type} · ${transactions.length} transactions · Balance ${fmtMoney(balance)}`,
      `account-${account.name.replace(/\s+/g, '-')}-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )


  return (
    <div className="mx-auto max-w-4xl">
      <AccountingTabs />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{account.name}</h1>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge variant="outline">{account.type}</Badge>
            <Badge variant={account.active ? 'default' : 'secondary'}>
              {account.active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
          <Button variant="outline" onClick={() => navigate('/accounts')}>
            <ArrowLeft className="size-4" /> Back
          </Button>
          {full && (
            <Button onClick={() => navigate(`/accounts/${account.id}/edit`)}>
              <Pencil className="size-4" /> Edit
            </Button>
          )}
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Detail label="Account Type" value={account.type} />
        <Detail label="Detail Type" value={account.detailType} />
        <Detail
          label="Parent Account"
          value={
            account.parentId
              ? (db.accounts.find((p) => p.id === account.parentId)?.name ?? '—')
              : '—'
          }
        />
        <Detail label="Account Group" value={account.group} />
      </div>

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-6">
          <p className="text-sm text-muted-foreground">
            Current balance ({isCreditNormal(account.type) ? 'credit' : 'debit'} normal balance)
          </p>
          <p className="nums text-2xl font-extrabold">{fmtMoney(balance)}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Transactions ({transactions.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No transactions posted to this account yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="max-md:hidden">Memo</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((t, i) => (
                  <TableRow key={t.entryId + i}>
                    <TableCell>{fmtDate(t.date)}</TableCell>
                    <TableCell className="font-medium">{t.reference || '—'}</TableCell>
                    <TableCell className="max-md:hidden">{t.memo || '—'}</TableCell>
                    <TableCell className="nums text-right">
                      {t.debit > 0 ? fmtMoney(t.debit) : '—'}
                    </TableCell>
                    <TableCell className="nums text-right">
                      {t.credit > 0 ? fmtMoney(t.credit) : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="nums mt-1 font-bold">{value}</p>
      </CardContent>
    </Card>
  )
}
