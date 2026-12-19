import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  Landmark,
  Pencil,
  PieChart,
  Trash2,
  Wallet,
} from 'lucide-react'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { loanChargesPaid, loanInterest, loanLatePenalty, loanOutstanding, loanStage } from '@/lib/loan'
import { obligationPenalty, obligationStatus } from '@/lib/obligations'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { EmptyState, PageHeader } from '@/components/common'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { NumInput } from '@/components/ui/num-input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import type { LiabilityRemovalSelection, Obligation, ObligationKind } from '@/types'
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import { stageStyle } from '@/pages/LoanApplications'

interface TxRow {
  id: string
  date: string
  type: 'contribution' | 'disbursement' | 'payment' | 'liability' | 'fine'
  description: string
  moneyIn: number // money the fund received from the member
  moneyOut: number // money the fund paid out to the member
}

const typeBadge: Record<TxRow['type'], { label: string; className: string }> = {
  contribution: { label: 'Contribution', className: 'bg-blue-500/10 text-blue-600 border-blue-500/30' },
  disbursement: { label: 'Loan disbursement', className: 'bg-amber-500/10 text-amber-600 border-amber-500/30' },
  payment: { label: 'Loan payment', className: 'bg-primary/10 text-primary border-primary/20' },
  liability: { label: 'Liability payment', className: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30' },
  fine: { label: 'Fine', className: 'bg-red-500/10 text-red-600 border-red-500/30' },
}

const LIAB_KINDS: { key: Obligation['kind']; label: string }[] = [
  { key: 'saving', label: 'Monthly saving' },
  { key: 'contribution', label: 'Contribution' },
  { key: 'fine', label: 'Fine' },
  { key: 'penalty', label: 'Penalty' },
  { key: 'other', label: 'Other' },
]

const LIABILITY_KIND_LABEL: Record<ObligationKind, string> = {
  saving: 'Monthly saving',
  contribution: 'Contribution',
  fine: 'Fine',
  penalty: 'Penalty',
  interest: 'Loan interest',
  loan: 'Loan balance',
  other: 'Other',
}

export default function MemberStatement() {
  const { id } = useParams()
  const navigate = useNavigate()
  const {
    db,
    payObligation,
    addObligation,
    removeLiabilities,
    editLiability,
    addPendingPayment,
  } = useStore()
  const { role, memberId: authMemberId } = useAuth()
  const full = isElevated(role)
  const micro = db.settings.microfinance
  const today = todayISO()
  const [paying, setPaying] = useState<Obligation | null>(null)
  const [txPerPage, setTxPerPage] = useState(10)
  const [txPage, setTxPage] = useState(1)
  const [liabPerPage, setLiabPerPage] = useState(10)
  const [liabPage, setLiabPage] = useState(1)
  const [loanPerPage, setLoanPerPage] = useState(10)
  const [loanPage, setLoanPage] = useState(1)
  const [payAmount, setPayAmount] = useState(0)
  const [payDate, setPayDate] = useState(todayISO())
  const [payOnlyLateFine, setPayOnlyLateFine] = useState(false)
  const [liabOpen, setLiabOpen] = useState(false)
  const [liabKind, setLiabKind] = useState<'fine' | 'penalty' | 'saving' | 'other'>('fine')
  const [liabDesc, setLiabDesc] = useState('')
  const [liabAmount, setLiabAmount] = useState(0)
  const [liabRemoveOpen, setLiabRemoveOpen] = useState(false)
  const [liabRemoveSelections, setLiabRemoveSelections] = useState<LiabilityRemovalSelection[]>([])
  const [liabRemoveReason, setLiabRemoveReason] = useState('')
  const [liabEditing, setLiabEditing] = useState<Obligation | null>(null)
  const [liabEditLabel, setLiabEditLabel] = useState('')
  const [liabEditAmount, setLiabEditAmount] = useState(0)
  const [liabEditPeriod, setLiabEditPeriod] = useState('')
  const [liabEditReason, setLiabEditReason] = useState('')
  const [liabDate, setLiabDate] = useState(todayISO())
  const [loanLiabOpen, setLoanLiabOpen] = useState(false)
  const [loanLiabKind, setLoanLiabKind] = useState<'loan' | 'interest' | 'penalty'>('loan')
  const [loanLiabDesc, setLoanLiabDesc] = useState('')
  const [loanLiabAmount, setLoanLiabAmount] = useState(0)
  const [loanLiabDate, setLoanLiabDate] = useState(todayISO())
  const [loanLiabLoanId, setLoanLiabLoanId] = useState('')
  const [payAccountId, setPayAccountId] = useState('')
  const [liabSearch, setLiabSearch] = useState('')
  const [loanSearch, setLoanSearch] = useState('')
  const [txSearch, setTxSearch] = useState('')
  const cashAccounts = db.accounts.filter(
    (a) => a.type === 'Cash and cash equivalents' && a.active,
  )

  const member = db.members.find((m) => m.id === id)

  // active loans with a remaining balance — selectable in the Add loan / interest dialog
  const activeLoans = useMemo(
    () =>
      db.loans.filter(
        (l) => l.memberId === id && l.disbursedAt && loanOutstanding(l, db.obligations) > 0,
      ),
    [db.loans, db.obligations, id],
  )

  // member's liabilities, newest period first — loan-linked liabilities (added via
  // "Add loan / interest") live on the Loans table instead and are not repeated here
  const memberObligations = useMemo(
    () =>
      db.obligations
        .filter((o) => o.memberId === id && !o.loanId)
        .sort((a, b) => b.period.localeCompare(a.period)),
    [db.obligations, id],
  )
  const removableObligations = db.obligations.filter(
    (o) => o.memberId === id && o.paid === 0 && (o.penaltyPaid ?? 0) === 0,
  )
  const removableLateFines = db.obligations.filter(
    (o) =>
      o.memberId === id &&
      o.kind === 'saving' &&
      obligationPenalty(o, micro, today) > 0,
  )
  const toggleRemovalSelection = (
    selection: LiabilityRemovalSelection,
    checked: boolean,
  ) => {
    setLiabRemoveSelections((current) => {
      const exists = current.some(
        (item) => item.type === selection.type && item.obligationId === selection.obligationId,
      )
      if (checked && !exists) return [...current, selection]
      if (!checked) {
        return current.filter(
          (item) =>
            item.type !== selection.type || item.obligationId !== selection.obligationId,
        )
      }
      return current
    })
  }
  const searchedObligations = useMemo(() => {
    const q = liabSearch.trim().toLowerCase()
    if (!q) return memberObligations
    return memberObligations.filter((o) =>
      `${o.label} ${o.period} ${o.kind}`.toLowerCase().includes(q),
    )
  }, [memberObligations, liabSearch])
  const liabMaxPage = Math.max(1, Math.ceil(searchedObligations.length / liabPerPage))
  const liabPageSafe = Math.min(liabPage, liabMaxPage)
  const visibleObligations = searchedObligations.slice(
    (liabPageSafe - 1) * liabPerPage,
    liabPageSafe * liabPerPage,
  )
  const lateFineDue = paying ? obligationPenalty(paying, micro, payDate) : 0

  const data = useMemo(() => {
    if (!member) return null
    const mShares = db.shares.filter((s) => s.memberId === member.id)
    const mLoans = db.loans.filter((l) => l.memberId === member.id)
    const disbursedLoans = mLoans.filter((l) => l.disbursedAt)

    const txs: TxRow[] = [
      ...mShares.map((s) => ({
        id: s.id,
        date: s.date,
        type: 'contribution' as const,
        description: `Share purchase — ${s.shares} shares @ ${fmtMoney(s.pricePerShare)}`,
        moneyIn: s.shares * s.pricePerShare,
        moneyOut: 0,
      })),
      ...disbursedLoans.map((l) => ({
        id: `dis-${l.id}`,
        date: l.disbursedAt!,
        type: 'disbursement' as const,
        description: `Loan disbursed — ${l.purpose || 'General loan'} (${l.monthlyRate}% × ${l.termMonths} mo)`,
        moneyIn: 0,
        moneyOut: l.principal,
      })),
      ...mLoans.flatMap((l) =>
        l.repayments.map((r) => ({
          id: r.id,
          date: r.date,
          type: 'payment' as const,
          description: `Loan payment — ${l.purpose || 'General loan'}`,
          moneyIn: r.amount,
          moneyOut: 0,
        })),
      ),
      // every breakdown entry of a payment (liability / fine parts) gets its own row
      ...db.journal
        .filter((e) => {
          if (e.refKind === 'fine') return e.refId === member.id
          if (e.refKind !== 'obligation' || !e.refId) return false
          return db.obligations.find((o) => o.id === e.refId)?.memberId === member.id
        })
        .map((e) => ({
          id: e.id,
          date: e.date,
          type: e.refKind === 'fine' ? ('fine' as const) : ('liability' as const),
          description: `${e.reference} — ${e.memo}`,
          moneyIn: e.lines.reduce((s, l) => s + l.debit, 0),
          moneyOut: 0,
        })),
    ].sort((a, b) => b.date.localeCompare(a.date))

    return {
      shareCount: mShares.reduce((s, x) => s + x.shares, 0),
      contributions: mShares.reduce((s, x) => s + x.shares * x.pricePerShare, 0),
      loans: disbursedLoans,
      principal: disbursedLoans.reduce((s, l) => s + l.principal, 0),
      payments: mLoans.reduce((s, l) => s + l.repayments.reduce((a, r) => a + r.amount, 0), 0),
      outstanding: disbursedLoans.reduce((s, l) => s + loanOutstanding(l, db.obligations), 0),
      txs,
    }
  }, [member, db.shares, db.loans, db.obligations, db.journal])

  if (!member || !data) {
    return (
      <EmptyState
        icon={<Wallet className="size-6" />}
        title="Member not found"
        hint="This member may have been deleted."
        action={
          <Button variant="outline" onClick={() => navigate('/manager/balances')}>
            <ArrowLeft className="size-4" /> Back to Member Balance
          </Button>
        }
      />
    )
  }

  // search filters — totals rows follow these filtered lists
  const loanQ = loanSearch.trim().toLowerCase()
  const visibleLoans = loanQ
    ? data.loans.filter((l) =>
        `${l.purpose ?? ''} ${l.disbursedAt ?? ''} ${loanStage(l, db.obligations)}`
          .toLowerCase()
          .includes(loanQ),
      )
    : data.loans
  const txQ = txSearch.trim().toLowerCase()
  const filteredTxs = txQ
    ? data.txs.filter((t) =>
        `${t.description} ${typeBadge[t.type].label} ${t.date}`.toLowerCase().includes(txQ),
      )
    : data.txs

  // pagination — page 1..maxPage, clamped when the filter shrinks the list
  const loanMaxPage = Math.max(1, Math.ceil(visibleLoans.length / loanPerPage))
  const loanPageSafe = Math.min(loanPage, loanMaxPage)
  const pagedLoans = visibleLoans.slice(
    (loanPageSafe - 1) * loanPerPage,
    loanPageSafe * loanPerPage,
  )
  const txMaxPage = Math.max(1, Math.ceil(filteredTxs.length / txPerPage))
  const txPageSafe = Math.min(txPage, txMaxPage)
  const pagedTxs = filteredTxs.slice((txPageSafe - 1) * txPerPage, txPageSafe * txPerPage)

  const renderPager = (
    pageSafe: number,
    maxPage: number,
    setPage: React.Dispatch<React.SetStateAction<number>>,
  ) => (
    <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted-foreground print:hidden">
      <Button
        size="sm"
        variant="outline"
        disabled={pageSafe <= 1}
        onClick={() => setPage((p) => Math.max(1, p - 1))}
      >
        <ChevronLeft className="size-4" /> Previous
      </Button>
      <span>
        Page {pageSafe} of {maxPage}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={pageSafe >= maxPage}
        onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
      >
        Next <ChevronRight className="size-4" />
      </Button>
    </div>
  )

  // ---- export ----
  const exportHead = ['Date', 'Type', 'Description', 'Money in (TZS)', 'Money out (TZS)']
  const exportRows = () =>
    data.txs.map((t) => [
      fmtDate(t.date),
      typeBadge[t.type].label,
      t.description,
      t.moneyIn > 0 ? t.moneyIn : '',
      t.moneyOut > 0 ? t.moneyOut : '',
    ])
  const exportCsv = () =>
    downloadCsv(`statement-${member.name.replace(/\s+/g, '-')}-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Statement: ${member.name}`,
      `Member since ${fmtDate(member.joinedAt)} · ${data.txs.length} transactions`,
      `statement-${member.name.replace(/\s+/g, '-')}-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  return (
    <div>
      <PageHeader
        title={member.name}
        description={`Member since ${fmtDate(member.joinedAt)} · ${member.phone} · Full account statement`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            <Button variant="outline" onClick={() => navigate('/manager/balances')}>
              <ArrowLeft className="size-4" /> Back
            </Button>
          </div>
        }
      />

      {/* Balances */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <PieChart className="size-4" /> Contributions (shares)
            </p>
            <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(data.contributions)}</p>
            <p className="text-xs text-muted-foreground">{data.shareCount} shares</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Landmark className="size-4" /> Loans disbursed
            </p>
            <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(data.principal)}</p>
            <p className="text-xs text-muted-foreground">{data.loans.length} loan(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <HandCoins className="size-4" /> Payments received
            </p>
            <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(data.payments)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Wallet className="size-4" /> Loan balance
            </p>
            <p className="nums mt-1 text-2xl font-extrabold">{fmtMoney(data.outstanding)}</p>
            <p className="text-xs text-muted-foreground">still owed to the fund</p>
          </CardContent>
        </Card>
      </div>

      {/* Loans */}
      {(
        <Card className="mb-6">
          <CardHeader className="grid-cols-1 items-center gap-3">
            <CardTitle className="text-base">Loans</CardTitle>
            <div className="flex items-center gap-2 justify-self-end">
              <Input
                value={loanSearch}
                onChange={(e) => {
                  setLoanSearch(e.target.value)
                  setLoanPage(1)
                }}
                placeholder="Search…"
                className="h-8 w-36"
                aria-label="Search loans"
              />
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                Show
                <Select
                  value={String(loanPerPage)}
                  onValueChange={(v) => {
                    setLoanPerPage(Number(v))
                    setLoanPage(1)
                  }}
                >
                  <SelectTrigger className="h-8 w-20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 20, 50, 100].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                of {visibleLoans.length}
              </div>
              {full && (
                <Button size="sm" variant="outline" onClick={() => setLoanLiabOpen(true)}>
                  + Add loan / interest
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {data.loans.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">No loans for this member yet.</p>
            ) : (
            <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Purpose</TableHead>
                  <TableHead>Disbursed</TableHead>
                  <TableHead className="text-right">Principal</TableHead>
                  <TableHead className="text-right">Interest</TableHead>
                  <TableHead className="text-right">Penalty</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedLoans.map((l) => {
                  const stage = loanStage(l, db.obligations)
                  const paid =
                    l.repayments.reduce((s, r) => s + r.amount, 0) +
                    loanChargesPaid(l, db.obligations)
                  const penalty = loanLatePenalty(l, db.obligations, micro, today)
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="font-medium">{l.purpose || 'General loan'}</TableCell>
                      <TableCell>{fmtDate(l.disbursedAt!)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(l.principal)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(loanInterest(l))}</TableCell>
                      <TableCell className="nums text-right">
                        {penalty > 0 ? (
                          <span className="text-red-600">{fmtMoney(penalty)}</span>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="nums text-right">{fmtMoney(paid)}</TableCell>
                      <TableCell className="nums text-right font-semibold">
                        {fmtMoney(loanOutstanding(l, db.obligations))}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant="outline" className={stageStyle[stage]}>
                          {stage}
                        </Badge>
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  )
                })}
                {/* added loan / interest / penalty entries, each as its own row under its loan */}
                {pagedLoans.flatMap((l) =>
                  db.obligations
                    .filter((o) => o.loanId === l.id)
                    .sort((a, b) => (a.date ?? a.createdAt).localeCompare(b.date ?? b.createdAt))
                    .map((o) => {
                      const bal = Math.max(0, o.amount - o.paid)
                      return (
                        <TableRow key={o.id} className="bg-muted/30">
                          <TableCell className="pl-8 text-sm text-muted-foreground">
                            ↳ {o.label}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {o.date ? fmtDate(o.date) : '—'}
                          </TableCell>
                          <TableCell className="nums text-right text-sm">
                            {o.kind === 'loan' ? fmtMoney(o.amount) : '—'}
                          </TableCell>
                          <TableCell className="nums text-right text-sm">
                            {o.kind === 'interest' ? fmtMoney(o.amount) : '—'}
                          </TableCell>
                          <TableCell className="nums text-right text-sm">
                            {o.kind === 'penalty' ? fmtMoney(o.amount) : '—'}
                          </TableCell>
                          <TableCell className="nums text-right text-sm">
                            {fmtMoney(o.paid)}
                          </TableCell>
                          <TableCell className="nums text-right text-sm font-semibold">
                            {fmtMoney(bal)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={
                                bal <= 0
                                  ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                                  : 'bg-blue-500/10 text-blue-600 border-blue-500/30'
                              }
                            >
                              {bal <= 0 ? 'Paid' : 'Due'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              {bal > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setPaying(o)
                                    setPayAmount(bal)
                                    setPayDate(today)
                                    setPayOnlyLateFine(false)
                                  }}
                                >
                                  Pay
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    }),
                )}
                {/* totals row — follows the search filter, includes added sub-rows */}
                {(() => {
                  const linked = (l: (typeof visibleLoans)[number], kind: string) =>
                    db.obligations
                      .filter((o) => o.loanId === l.id && o.kind === kind)
                      .reduce((s, o) => s + o.amount, 0)
                  const tPrincipal = visibleLoans.reduce(
                    (s, l) => s + l.principal + linked(l, 'loan'),
                    0,
                  )
                  const tInterest = visibleLoans.reduce(
                    (s, l) => s + loanInterest(l) + linked(l, 'interest'),
                    0,
                  )
                  const tPenalty = visibleLoans.reduce(
                    (s, l) =>
                      s + loanLatePenalty(l, db.obligations, micro, today) + linked(l, 'penalty'),
                    0,
                  )
                  // paid & balance already include the sub-rows — adding them again would double count
                  const tPaid = visibleLoans.reduce(
                    (s, l) =>
                      s +
                      l.repayments.reduce((x, r) => x + r.amount, 0) +
                      loanChargesPaid(l, db.obligations),
                    0,
                  )
                  const tBalance = visibleLoans.reduce(
                    (s, l) => s + loanOutstanding(l, db.obligations),
                    0,
                  )
                  return (
                    <TableRow className="border-t-2 bg-muted/50 font-bold">
                      <TableCell colSpan={2}>Total</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tPrincipal)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tInterest)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tPenalty)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tPaid)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tBalance)}</TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                  )
                })()}
              </TableBody>
            </Table>
            {renderPager(loanPageSafe, loanMaxPage, setLoanPage)}
            </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Mandatory obligations: monthly savings + community contributions */}
      {(
        <Card className="mb-6">
          <CardHeader className="grid-cols-1 items-center gap-3">
            <CardTitle className="text-base">Liabilities — savings & contributions</CardTitle>
            <div className="flex items-center gap-2 justify-self-end">
              <Input
                value={liabSearch}
                onChange={(e) => {
                  setLiabSearch(e.target.value)
                  setLiabPage(1)
                }}
                placeholder="Search…"
                className="h-8 w-36"
                aria-label="Search liabilities"
              />
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                Show
                <Select
                  value={String(liabPerPage)}
                  onValueChange={(v) => {
                    setLiabPerPage(Number(v))
                    setLiabPage(1)
                  }}
                >
                  <SelectTrigger className="h-8 w-20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 20, 50, 100].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                of {searchedObligations.length}
              </div>
              {full && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setLiabOpen(true)}>
                    + Add liability
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={removableObligations.length + removableLateFines.length === 0}
                    onClick={() => {
                      setLiabRemoveSelections([])
                      setLiabRemoveReason('')
                      setLiabRemoveOpen(true)
                    }}
                  >
                    <Trash2 className="size-4" /> Remove liability
                  </Button>
                </>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {memberObligations.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                No liabilities — use “Add liability” to record a fine, penalty or monthly
                saving for this member.
              </p>
            ) : (
            <>
            <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead>Item</TableHead>
                  {LIAB_KINDS.map((k) => (
                    <TableHead key={k.key} className="text-right">
                      {k.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Late fine</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleObligations.map((o) => {
                    const st = obligationStatus(o, micro, today)
                    return (
                      <TableRow key={o.id}>
                        <TableCell>{o.period}</TableCell>
                        <TableCell className="font-medium">{o.label}</TableCell>
                        {LIAB_KINDS.map((k) => (
                          <TableCell key={k.key} className="nums text-right">
                            {o.kind === k.key ? fmtMoney(o.amount) : '—'}
                          </TableCell>
                        ))}
                        <TableCell className="nums text-right">
                          {st.penalty > 0 ? (
                            <span className="text-red-600">{fmtMoney(st.penalty)}</span>
                          ) : (o.penaltyPaid ?? 0) > 0 ? (
                            <span title="Late fine already paid">
                              <span className="text-foreground">{fmtMoney(o.penaltyPaid ?? 0)}</span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="nums text-right">{fmtMoney(o.paid)}</TableCell>
                        <TableCell className="nums text-right font-semibold">
                          {fmtMoney(st.balance)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              st.status === 'Paid'
                                ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                                : st.status === 'Partial'
                                  ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
                                  : st.status === 'Overdue'
                                    ? 'bg-red-500/10 text-red-600 border-red-500/30'
                                    : 'bg-blue-500/10 text-blue-600 border-blue-500/30'
                            }
                          >
                            {st.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {full && o.paid === 0 && (o.penaltyPaid ?? 0) === 0 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Edit liability"
                                aria-label={`Edit ${o.label}`}
                                onClick={() => {
                                  setLiabEditing(o)
                                  setLiabEditLabel(o.label)
                                  setLiabEditAmount(o.amount)
                                  setLiabEditPeriod(o.period)
                                  setLiabEditReason('')
                                }}
                              >
                                <Pencil className="size-4" />
                              </Button>
                            )}
                            {st.balance > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setPaying(o)
                                  setPayAmount(st.balance)
                                  setPayDate(today)
                                  setPayOnlyLateFine(false)
                                }}
                              >
                                Pay
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                {/* totals row — follows the search filter */}
                {(() => {
                  const mine = searchedObligations
                  const stats = mine.map((o) => obligationStatus(o, micro, today))
                  const tPenalty =
                    stats.reduce((s, x) => s + x.penalty, 0) +
                    mine.reduce((s, o) => s + (o.penaltyPaid ?? 0), 0)
                  const tPaid = mine.reduce((s, o) => s + o.paid, 0)
                  const tBalance = stats.reduce((s, x) => s + x.balance, 0)
                  return (
                    <TableRow className="border-t-2 bg-muted/50 font-bold">
                      <TableCell colSpan={2}>Total</TableCell>
                      {LIAB_KINDS.map((k) => (
                        <TableCell key={k.key} className="nums text-right">
                          {fmtMoney(
                            mine
                              .filter((o) => o.kind === k.key)
                              .reduce((s, o) => s + o.amount, 0),
                          )}
                        </TableCell>
                      ))}
                      <TableCell className="nums text-right">{fmtMoney(tPenalty)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tPaid)}</TableCell>
                      <TableCell className="nums text-right">{fmtMoney(tBalance)}</TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                  )
                })()}
              </TableBody>
            </Table>
            </div>
            {renderPager(liabPageSafe, liabMaxPage, setLiabPage)}
            </>
            )}
          </CardContent>
        </Card>
      )}

      {/* All transactions */}
      <Card>
        <CardHeader className="grid-cols-1 items-center gap-3">
          <CardTitle className="text-base">All transactions</CardTitle>
          <div className="flex items-center gap-2 justify-self-end">
            <Input
              value={txSearch}
              onChange={(e) => {
                setTxSearch(e.target.value)
                setTxPage(1)
              }}
              placeholder="Search…"
              className="h-8 w-36"
              aria-label="Search transactions"
            />
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              Show
              <Select
                value={String(txPerPage)}
                onValueChange={(v) => {
                  setTxPerPage(Number(v))
                  setTxPage(1)
                }}
              >
                <SelectTrigger className="h-8 w-20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 20, 50, 100].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              of {filteredTxs.length}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredTxs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {data.txs.length === 0
                ? 'No transactions recorded for this member yet.'
                : 'No transactions match your search.'}
            </p>
          ) : (
            <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Money in</TableHead>
                  <TableHead className="text-right">Money out</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedTxs.map((t) => {
                  const b = typeBadge[t.type]
                  return (
                    <TableRow key={t.id}>
                      <TableCell>{fmtDate(t.date)}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={b.className}>
                          {b.label}
                        </Badge>
                      </TableCell>
                      <TableCell>{t.description}</TableCell>
                      <TableCell className="nums text-right text-primary">
                        {t.moneyIn > 0 ? fmtMoney(t.moneyIn) : '—'}
                      </TableCell>
                      <TableCell className="nums text-right text-destructive">
                        {t.moneyOut > 0 ? fmtMoney(t.moneyOut) : '—'}
                      </TableCell>
                    </TableRow>
                  )
                })}
                {/* totals row — follows the search filter, not just the visible page */}
                <TableRow className="border-t-2 bg-muted/50 font-bold">
                  <TableCell colSpan={3}>Total</TableCell>
                  <TableCell className="nums text-right text-primary">
                    {fmtMoney(filteredTxs.reduce((s, t) => s + t.moneyIn, 0))}
                  </TableCell>
                  <TableCell className="nums text-right text-destructive">
                    {fmtMoney(filteredTxs.reduce((s, t) => s + t.moneyOut, 0))}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
            {renderPager(txPageSafe, txMaxPage, setTxPage)}
            </>
          )}
        </CardContent>
      </Card>

      {/* Pay obligation dialog */}
      <Dialog open={paying !== null} onOpenChange={(o) => !o && setPaying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pay — {paying?.label}</DialogTitle>
          </DialogHeader>
          {paying && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (payAmount <= 0) {
                  toast.error('Enter an amount greater than zero')
                  return
                }
                if (payOnlyLateFine && (paying.kind !== 'saving' || lateFineDue <= 0)) {
                  toast.error('There is no late fine due to pay')
                  return
                }
                if (payOnlyLateFine && payAmount > lateFineDue) {
                  toast.error(`Late fine due is ${fmtMoney(lateFineDue)}`)
                  return
                }
                if (full) {
                  payObligation(
                    paying.id,
                    payAmount,
                    payDate,
                    payAccountId || undefined,
                    payOnlyLateFine,
                  )
                  toast.success(`Payment of ${fmtMoney(payAmount)} recorded`)
                } else {
                  // normal member — the payment waits for approval before reaching the books
                  addPendingPayment({
                    createdBy: authMemberId ?? '',
                    payType: payOnlyLateFine
                      ? 'latefine'
                      : paying.kind === 'fine'
                        ? 'fine'
                        : paying.kind === 'saving'
                          ? 'saving'
                          : paying.kind === 'contribution'
                            ? 'contribution'
                            : 'other',
                    memberId: paying.memberId,
                    obligationId: paying.id,
                    amount: payAmount,
                    date: payDate,
                    depositAccountId: payAccountId || undefined,
                  })
                  toast.success('Payment sent for approval — the Accountant will record it')
                }
                setPaying(null)
              }}
              className="space-y-4"
            >
              <p className="text-sm text-muted-foreground">
                Balance due (incl. penalty):{' '}
                <span className="nums font-semibold text-foreground">
                  {fmtMoney(obligationStatus(paying, micro, today).balance)}
                </span>
              </p>
              {paying.kind === 'saving' && lateFineDue > 0 && (
                <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
                  <Checkbox
                    checked={payOnlyLateFine}
                    onCheckedChange={(checked) => {
                      const payFineOnly = checked === true
                      setPayOnlyLateFine(payFineOnly)
                      setPayAmount(payFineOnly ? lateFineDue : obligationStatus(paying, micro, today).balance)
                    }}
                  />
                  <span>
                    Pay late fine only — <span className="nums font-semibold">{fmtMoney(lateFineDue)}</span>
                  </span>
                </label>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Amount (TZS) *</Label>
                  <NumInput min="0" step="any" value={payAmount} onValue={setPayAmount} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="obl-date">Date *</Label>
                  <Input
                    id="obl-date"
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Deposit account (bank / cash)</Label>
                <Select value={payAccountId} onValueChange={setPayAccountId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="e.g. Cash on Hand, Bank Account" />
                  </SelectTrigger>
                  <SelectContent>
                    {cashAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPaying(null)}>
                  Cancel
                </Button>
                <Button type="submit">{full ? 'Save payment' : 'Send for approval'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Add liability dialog */}
      <Dialog open={liabOpen} onOpenChange={setLiabOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add liability — {member.name}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (liabAmount <= 0) {
                toast.error('Enter an amount greater than zero')
                return
              }
              const kindLabel =
                liabKind === 'fine' ? 'Fine'
                : liabKind === 'penalty' ? 'Penalty'
                : liabKind === 'saving' ? 'Monthly saving'
                : 'Liability'
              addObligation({
                memberId: member.id,
                kind: liabKind,
                label: liabDesc.trim() ? `${kindLabel} — ${liabDesc.trim()}` : kindLabel,
                period: liabDate.slice(0, 7),
                date: liabDate,
                amount: liabAmount,
              })
              toast.success('Liability added to member balance')
              setLiabOpen(false)
              setLiabDesc('')
              setLiabAmount(0)
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label>Liability type *</Label>
              <Select
                value={liabKind}
                onValueChange={(v) => setLiabKind(v as typeof liabKind)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fine">Fine</SelectItem>
                  <SelectItem value="penalty">Penalty</SelectItem>
                  <SelectItem value="saving">Monthly saving</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="liab-desc">Description</Label>
              <Input
                id="liab-desc"
                value={liabDesc}
                onChange={(e) => setLiabDesc(e.target.value)}
                placeholder="e.g. Late meeting attendance"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Amount (TZS) *</Label>
                <NumInput min="0" step="any" value={liabAmount} onValue={setLiabAmount} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="liab-date">Date *</Label>
                <Input
                  id="liab-date"
                  type="date"
                  value={liabDate}
                  onChange={(e) => setLiabDate(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setLiabOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add liability</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add loan / interest liability dialog */}
      <Dialog open={loanLiabOpen} onOpenChange={setLoanLiabOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add loan / interest — {member.name}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const loan = activeLoans.find((l) => l.id === loanLiabLoanId)
              if (!loan) {
                toast.error('Select the loan this amount belongs to')
                return
              }
              if (loanLiabAmount <= 0) {
                toast.error('Enter an amount greater than zero')
                return
              }
              const base = `${loanLiabKind === 'loan' ? 'Loan' : loanLiabKind === 'interest' ? 'Interest' : 'Penalty'} — ${loan.purpose || 'General loan'}`
              addObligation({
                memberId: member.id,
                kind: loanLiabKind,
                loanId: loan.id,
                label: loanLiabDesc.trim() ? `${base} — ${loanLiabDesc.trim()}` : base,
                period: loanLiabDate.slice(0, 7),
                date: loanLiabDate,
                amount: loanLiabAmount,
              })
              toast.success('Added to member balance')
              setLoanLiabOpen(false)
              setLoanLiabDesc('')
              setLoanLiabAmount(0)
              setLoanLiabDate(todayISO())
              setLoanLiabLoanId('')
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label>Type *</Label>
              <Select
                value={loanLiabKind}
                onValueChange={(v) => {
                  const kind = v as 'loan' | 'interest' | 'penalty'
                  setLoanLiabKind(kind)
                  const loan = activeLoans.find((l) => l.id === loanLiabLoanId)
                  if (loan) {
                    setLoanLiabAmount(
                      kind === 'loan'
                        ? loanOutstanding(loan, db.obligations)
                        : kind === 'interest'
                          ? loanInterest(loan)
                          : 0,
                    )
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="loan">Loan</SelectItem>
                  <SelectItem value="interest">Interest</SelectItem>
                  <SelectItem value="penalty">Penalty</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Loan *</Label>
              {activeLoans.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  This member has no active loan with an outstanding balance.
                </p>
              ) : (
                <Select
                  value={loanLiabLoanId}
                  onValueChange={(v) => {
                    setLoanLiabLoanId(v)
                    const loan = activeLoans.find((l) => l.id === v)
                    if (loan) {
                      setLoanLiabAmount(
                        loanLiabKind === 'loan'
                          ? loanOutstanding(loan, db.obligations)
                          : loanLiabKind === 'interest'
                            ? loanInterest(loan)
                            : 0,
                      )
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select loan" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeLoans.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.purpose || 'General loan'} — {fmtDate(l.disbursedAt!)} — balance{' '}
                        {fmtMoney(loanOutstanding(l, db.obligations))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="ll-desc">Description</Label>
              <Input
                id="ll-desc"
                value={loanLiabDesc}
                onChange={(e) => setLoanLiabDesc(e.target.value)}
                placeholder="e.g. Loan balance brought forward"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Amount (TZS) *</Label>
                <NumInput min="0" step="any" value={loanLiabAmount} onValue={setLoanLiabAmount} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ll-date">Date *</Label>
                <Input
                  id="ll-date"
                  type="date"
                  value={loanLiabDate}
                  onChange={(e) => setLoanLiabDate(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setLoanLiabOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add to balance</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={liabEditing !== null}
        onOpenChange={(open) => {
          if (!open) setLiabEditing(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit liability — {member.name}</DialogTitle>
          </DialogHeader>
          {liabEditing && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const error = editLiability(
                  liabEditing.id,
                  {
                    label: liabEditLabel,
                    amount: liabEditAmount,
                    period: liabEditPeriod,
                  },
                  liabEditReason,
                )
                if (error) {
                  toast.error(error)
                  return
                }
                toast.success('Liability updated and recorded in the Audit Report')
                setLiabEditing(null)
              }}
              className="space-y-4"
            >
              <p className="text-sm text-muted-foreground">
                Only unpaid liabilities can be edited. The original and updated values will be
                recorded in the Audit Report.
              </p>
              <div className="space-y-2">
                <Label htmlFor="edit-liability-description">Description *</Label>
                <Input
                  id="edit-liability-description"
                  value={liabEditLabel}
                  onChange={(e) => setLiabEditLabel(e.target.value)}
                  maxLength={200}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Amount (TZS) *</Label>
                  <NumInput min="0" step="any" value={liabEditAmount} onValue={setLiabEditAmount} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-liability-period">Period *</Label>
                  <Input
                    id="edit-liability-period"
                    type="month"
                    value={liabEditPeriod}
                    onChange={(e) => setLiabEditPeriod(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-liability-reason">Reason for edit *</Label>
                <Textarea
                  id="edit-liability-reason"
                  value={liabEditReason}
                  onChange={(e) => setLiabEditReason(e.target.value)}
                  placeholder="Explain why this liability is being edited"
                  maxLength={500}
                  required
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setLiabEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!liabEditReason.trim()}>
                  Save changes
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={liabRemoveOpen}
        onOpenChange={(open) => {
          setLiabRemoveOpen(open)
          if (!open) {
            setLiabRemoveSelections([])
            setLiabRemoveReason('')
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose liabilities to remove — {member.name}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Select unpaid liabilities or late fines. Give a reason; each removal will be saved in
            the financial report.
          </p>
          <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border p-2">
            {removableObligations.map((o) => (
              <label
                key={`liability:${o.id}`}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
              >
                <Checkbox
                  checked={liabRemoveSelections.some(
                    (item) => item.type === 'liability' && item.obligationId === o.id,
                  )}
                  onCheckedChange={(checked) =>
                    toggleRemovalSelection(
                      { type: 'liability', obligationId: o.id },
                      checked === true,
                    )
                  }
                />
                <span className="min-w-0 flex-1 truncate">
                  <span className="mr-2 text-muted-foreground">{LIABILITY_KIND_LABEL[o.kind]}</span>
                  {o.label}
                </span>
                <span className="nums shrink-0">{fmtMoney(o.amount)}</span>
              </label>
            ))}
            {removableLateFines.map((o) => {
              const amount = obligationPenalty(o, micro, today)
              return (
                <label
                  key={`latefine:${o.id}`}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
                >
                  <Checkbox
                    checked={liabRemoveSelections.some(
                      (item) => item.type === 'latefine' && item.obligationId === o.id,
                    )}
                    onCheckedChange={(checked) =>
                      toggleRemovalSelection(
                        { type: 'latefine', obligationId: o.id },
                        checked === true,
                      )
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="mr-2 text-muted-foreground">Late fine</span>
                    {o.label}
                  </span>
                  <span className="nums shrink-0">{fmtMoney(amount)}</span>
                </label>
              )
            })}
          </div>
          <div className="space-y-2">
            <Label htmlFor="remove-liability-reason">Reason for removal *</Label>
            <Textarea
              id="remove-liability-reason"
              value={liabRemoveReason}
              onChange={(e) => setLiabRemoveReason(e.target.value)}
              placeholder="Explain why this liability is being removed"
              maxLength={500}
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLiabRemoveOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={liabRemoveSelections.length === 0 || !liabRemoveReason.trim()}
              onClick={() => {
                const error = removeLiabilities(liabRemoveSelections, liabRemoveReason)
                if (error) {
                  toast.error(error)
                  return
                }
                toast.success('Selected liabilities removed and recorded')
                setLiabRemoveOpen(false)
              }}
            >
              Remove selected ({liabRemoveSelections.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
