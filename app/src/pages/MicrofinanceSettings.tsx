import { useState } from 'react'
import { Percent, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { fmtDate, fmtMoney } from '@/lib/format'
import type { CommunityContribution, InterestRate, MicrofinanceSettings } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NumInput } from '@/components/ui/num-input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ConfirmDialog, PageHeader } from '@/components/common'

type BoolKey = {
  [K in keyof MicrofinanceSettings]: MicrofinanceSettings[K] extends boolean ? K : never
}[keyof MicrofinanceSettings]

export default function MicrofinanceSettings() {
  const {
    db,
    updateMicroSettings,
    addInterestRate,
    updateInterestRate,
    deleteInterestRate,
    addContribution,
    deleteContribution,
  } = useStore()

  // local copy of the settings — committed only when Save is clicked
  const [form, setForm] = useState<MicrofinanceSettings>(() => ({
    ...db.settings.microfinance,
  }))
  const s = form
  const patchForm = (p: Partial<MicrofinanceSettings>) => setForm((f) => ({ ...f, ...p }))
  const [dirty, setDirty] = useState(false)
  const [holidayInput, setHolidayInput] = useState('')
  const patch = (p: Partial<MicrofinanceSettings>) => {
    patchForm(p)
    setDirty(true)
  }

  const saveAll = () => {
    updateMicroSettings(form)
    setDirty(false)
    toast.success('Microfinance settings saved')
  }

  // ---- interest rate registration dialog ----
  const [rateOpen, setRateOpen] = useState(false)
  const [rName, setRName] = useState('')
  const [rRate, setRRate] = useState('')
  const [rMin, setRMin] = useState('')
  const [rMax, setRMax] = useState('')
  const [toDeleteRate, setToDeleteRate] = useState<InterestRate | null>(null)

  // ---- community contributions ----
  const { contributions } = db
  // community contributions attach to liability accounts — paying a member's contribution
  // increases the fund's liability to pay it out later
  const incomeAccounts = db.accounts.filter(
    (a) =>
      (a.type === 'Accounts payable (A/P)' ||
        a.type === 'Current liabilities' ||
        a.type === 'Non-current liabilities' ||
        a.type === 'Credit card') &&
      a.active,
  )
  const emptyContribution = {
    name: '',
    description: '',
    amount: 0,
    accountId: '',
    frequency: 'monthly' as CommunityContribution['frequency'],
    mandatory: true,
  }
  const [ccOpen, setCcOpen] = useState(false)
  const [ccForm, setCcForm] = useState(emptyContribution)
  const [ccToDelete, setCcToDelete] = useState<CommunityContribution | null>(null)

  const submitContribution = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ccForm.name.trim()) {
      toast.error('Enter the contribution name')
      return
    }
    if (!ccForm.accountId) {
      toast.error('Choose the account to attach this contribution to')
      return
    }
    if (ccForm.amount <= 0) {
      toast.error('Enter an amount greater than zero')
      return
    }
    addContribution({ ...ccForm, name: ccForm.name.trim(), active: true })
    toast.success(
      ccForm.mandatory
        ? 'Contribution added — liability created for every active member'
        : 'Contribution added (optional)',
    )
    setCcForm(emptyContribution)
    setCcOpen(false)
  }

  const setBool = (key: BoolKey, v: boolean) => patch({ [key]: v })

  const submitRate = (e: React.FormEvent) => {
    e.preventDefault()
    const rate = Number(rRate)
    if (!rName.trim()) return toast.error('Rate name is required')
    if (!Number.isFinite(rate) || rate <= 0) return toast.error('Rate must be a positive number')
    addInterestRate({
      name: rName.trim(),
      rate,
      minAmount: Number(rMin) || 0,
      maxAmount: Number(rMax) || 0,
      active: true,
    })
    toast.success(`Interest rate "${rName.trim()}" registered`)
    setRateOpen(false)
    setRName('')
    setRRate('')
    setRMin('')
    setRMax('')
  }

  return (
    <div>
      <PageHeader
        title="Microfinance Settings"
        description="Loan, savings, share and penalty rules. Click Save settings to apply your changes."
        action={
          <div className="flex items-center gap-2">
            {dirty && <span className="text-sm text-amber-600">Unsaved changes</span>}
            <Button variant="outline" onClick={() => setRateOpen(true)}>
              <Percent className="size-4" /> Register interest rate
            </Button>
            <Button onClick={saveAll} disabled={!dirty}>
              <Save className="size-4" /> Save settings
            </Button>
          </div>
        }
      />

      {/* Registered interest rates */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Interest Rates</CardTitle>
        </CardHeader>
        <CardContent>
          {db.interestRates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No interest rates registered yet. Click "Register interest rate" to add one — registered
              rates can be picked when issuing a loan.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Rate (% / month)</TableHead>
                  <TableHead className="text-right">Min loan amount</TableHead>
                  <TableHead className="text-right">Max loan amount</TableHead>
                  <TableHead>Registered</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {db.interestRates.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="nums text-right">{r.rate}%</TableCell>
                    <TableCell className="nums text-right">
                      {r.minAmount > 0 ? fmtMoney(r.minAmount) : '—'}
                    </TableCell>
                    <TableCell className="nums text-right">
                      {r.maxAmount > 0 ? fmtMoney(r.maxAmount) : '—'}
                    </TableCell>
                    <TableCell>{fmtDate(r.createdAt)}</TableCell>
                    <TableCell>
                      <Switch
                        checked={r.active}
                        onCheckedChange={(v) => updateInterestRate(r.id, { active: v })}
                        aria-label={`Activate ${r.name}`}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => setToDeleteRate(r)}>
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Main settings grid */}
      <Card className="mb-6">
        <CardContent className="grid gap-x-6 gap-y-5 pt-6 md:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-2">
            <Label>Interest Formula *</Label>
            <Select
              value={s.interestFormula}
              onValueChange={(v) =>
                patch({ interestFormula: v as MicrofinanceSettings['interestFormula'] })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="reducing">Reducing Balance</SelectItem>
                <SelectItem value="flat">Flat Rate</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-par">PAR *</Label>
            <NumInput id="ms-par" min="0" value={s.par} onValue={(n) => patch({ par: n })} />
          </div>

          <div className="space-y-2">
            <Label>For SACCOS &amp; VICOBA (select yes) *</Label>
            <Select
              value={s.saccosVicoba ? 'yes' : 'no'}
              onValueChange={(v) => patch({ saccosVicoba: v === 'yes' })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="yes">Yes</SelectItem>
                <SelectItem value="no">No</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Loan Approval Levels *</Label>
            <Select
              value={String(s.loanApprovalLevels)}
              onValueChange={(v) => patch({ loanApprovalLevels: Number(v) })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['0', '1', '2', '3'].map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {s.loanApprovalLevels > 0
                ? 'Loan applications must be approved before they become active.'
                : 'Loans are approved automatically when issued.'}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-remind">Before Overdue Days Reminder *</Label>
            <NumInput
              id="ms-remind"
              min="0"
              value={s.overdueReminderDays}
              onValue={(n) => patch({ overdueReminderDays: n })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-minsav">Minimum Savings Amount (per month — mandatory)</Label>
            <NumInput
              id="ms-minsav"
              min="0"
              step="0.01"
              value={s.minSavingsAmount}
              onValue={(n) => patch({ minSavingsAmount: n })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-pershare">Amount Per Share</Label>
            <NumInput
              id="ms-pershare"
              min="0"
              step="0.01"
              value={s.amountPerShare}
              onValue={(n) => patch({ amountPerShare: n })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-maxloan">Maximum Loan Amount</Label>
            <div className="flex items-center gap-2">
              <NumInput
                id="ms-maxloan"
                  min="0"
                value={s.maxLoanMultiple}
                onValue={(n) => patch({ maxLoanMultiple: n })}
              />
              <span className="shrink-0 text-sm text-muted-foreground">x (Savings Amount)</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ms-minshare">Minimum Share Amount</Label>
            <NumInput
              id="ms-minshare"
              min="0"
              step="0.01"
              value={s.minShareAmount}
              onValue={(n) => patch({ minShareAmount: n })}
            />
          </div>

          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.repaymentScheduleEdit}
                onCheckedChange={(v) => setBool('repaymentScheduleEdit', v === true)}
              />
              Repayment Schedule Edit
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.rescheduleFlatRate}
                onCheckedChange={(v) => setBool('rescheduleFlatRate', v === true)}
              />
              Rescheduling repayments on flat rate
            </label>
            <div className="space-y-2">
              <Label htmlFor="ms-unpaid">
                Number of unpaid terms from the last paid term to stop posting interest
              </Label>
              <NumInput
                id="ms-unpaid"
                  min="0"
                value={s.unpaidTermsStopInterest}
                onValue={(n) => patch({ unpaidTermsStopInterest: n })}
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.disburseToCustomerDeposits}
                onCheckedChange={(v) => setBool('disburseToCustomerDeposits', v === true)}
              />
              Disburse to Customer Deposits
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.repaymentAutoPost}
                onCheckedChange={(v) => setBool('repaymentAutoPost', v === true)}
              />
              Repayment auto-post from Customer Deposits
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.disburseMultipleBanks}
                onCheckedChange={(v) => setBool('disburseMultipleBanks', v === true)}
              />
              Disburse from multiple bank accounts
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.allowLoanOverpay}
                onCheckedChange={(v) => setBool('allowLoanOverpay', v === true)}
              />
              Allow Loan Overpay
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.allowRestructuringApprovals}
                onCheckedChange={(v) => setBool('allowRestructuringApprovals', v === true)}
              />
              Allow Loan Restructuring Approvals
            </label>
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="ms-corp">Corporate Loans Initial Amount</Label>
              <NumInput
                id="ms-corp"
                  min="0"
                step="0.01"
                value={s.corporateLoansInitialAmount}
                onValue={(n) => patch({ corporateLoansInitialAmount: n })}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.showLoanProvision}
                onCheckedChange={(v) => setBool('showLoanProvision', v === true)}
              />
              Show Loan Provision
            </label>
            <div className="space-y-2">
              <Label htmlFor="ms-penafter">Calculate Penalty After Due days</Label>
              <NumInput
                id="ms-penafter"
                  min="0"
                value={s.penaltyAfterDueDays}
                onValue={(n) => patch({ penaltyAfterDueDays: n })}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.collectFutureInterest}
                onCheckedChange={(v) => setBool('collectFutureInterest', v === true)}
              />
              Collect future interest on settlements
            </label>
          </div>

          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.guarantorSingleLoan}
                onCheckedChange={(v) => setBool('guarantorSingleLoan', v === true)}
              />
              Use Guarantor per single loan only
            </label>
            <div className="flex items-center gap-2">
              <Label htmlFor="ms-minguar" className="shrink-0 text-sm font-normal">
                Minimum guarantors per loan
              </Label>
              <NumInput
                id="ms-minguar"
                min="0"
                className="w-24"
                value={s.minGuarantors}
                onValue={(n) => patch({ minGuarantors: Math.max(0, Math.round(n)) })}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.clearPrincipalFirst}
                onCheckedChange={(v) => setBool('clearPrincipalFirst', v === true)}
              />
              Clear Principal First
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={s.recalcLoanAfterPayment}
                onCheckedChange={(v) => setBool('recalcLoanAfterPayment', v === true)}
              />
              Recalculate Loan After Payment
            </label>
          </div>

          <div className="space-y-2">
            <Label>Customer Approval Levels *</Label>
            <Select
              value={String(s.customerApprovalLevels)}
              onValueChange={(v) => patch({ customerApprovalLevels: Number(v) })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['0', '1', '2', '3'].map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Loan payment settings */}
      <Card className="mb-6">
        <CardHeader className="border-b">
          <CardTitle className="text-center text-sm font-bold tracking-wide">
            LOAN PAYMENT SETTINGS
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-5 pt-6 md:grid-cols-3">
          <div className="space-y-2">
            <Label>Payment Mode *</Label>
            <Select
              value={s.paymentMode}
              onValueChange={(v) =>
                patch({ paymentMode: v as MicrofinanceSettings['paymentMode'] })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="amortized">Amortized Loan Payment</SelectItem>
                <SelectItem value="per-term">Per Term Payment</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ms-payint">Pay Interest Before Due Days</Label>
            <NumInput
              id="ms-payint"
              min="0"
              value={s.payInterestBeforeDueDays}
              onValue={(n) => patch({ payInterestBeforeDueDays: n })}
            />
          </div>
          <div className="space-y-3 text-sm">
            <p>
              <strong>Amortized Loan Payment:</strong> First pays off the relevant interest for the
              due period, after which the remainder of the payment is put toward reducing the
              principal amount.
            </p>
            <p>
              <strong>Per Term Payment:</strong> Pays off the relevant interest and Principal of the
              due term, after which the remainder of the payment is put toward the next loan term.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Loan penalty calculation settings */}
      <Card className="mb-6">
        <CardHeader className="border-b">
          <CardTitle className="text-center text-sm font-bold tracking-wide">
            LOAN PENALTY CALCULATION SETTINGS
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-5 pt-6 md:grid-cols-3">
          <div className="space-y-2">
            <Label>Charge Loan Penalty *</Label>
            <Select
              value={s.chargePenalty ? 'yes' : 'no'}
              onValueChange={(v) => patch({ chargePenalty: v === 'yes' })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="yes">Yes</SelectItem>
                <SelectItem value="no">No</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Calculation Type *</Label>
            <Select
              value={s.penaltyCalcType}
              onValueChange={(v) =>
                patch({ penaltyCalcType: v as MicrofinanceSettings['penaltyCalcType'] })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="percentage">Percentage</SelectItem>
                <SelectItem value="fixed">Fixed Amount</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ms-penint">
              Penalty {s.penaltyCalcType === 'percentage' ? 'Interest (%)' : 'Amount (TZS)'}
            </Label>
            <NumInput
              id="ms-penint"
              min="0"
              step="0.01"
              value={s.penaltyInterest}
              onValue={(n) => patch({ penaltyInterest: n })}
            />
          </div>
          <div className="space-y-2">
            <Label>Penalty Type *</Label>
            <Select
              value={s.penaltyType}
              onValueChange={(v) =>
                patch({ penaltyType: v as MicrofinanceSettings['penaltyType'] })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="per-day">Per Day</SelectItem>
                <SelectItem value="per-week">Per Week</SelectItem>
                <SelectItem value="per-month">Per Month</SelectItem>
                <SelectItem value="one-time">One Time</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Saving (monthly serving) penalty calculation settings */}
      <Card className="mb-6">
        <CardHeader className="border-b">
          <CardTitle className="text-center text-sm font-bold tracking-wide">
            SAVING PENALTY CALCULATION SETTINGS
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-5 pt-6 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="ms-savgrace">Grace days into next month</Label>
            <NumInput
              id="ms-savgrace"
              min="0"
              value={s.savingPenaltyGraceDays}
              onValue={(n) => patch({ savingPenaltyGraceDays: Math.max(0, Math.round(n)) })}
            />
            <p className="text-xs text-muted-foreground">
              Grace days are counted as business days into the next month — Saturdays,
              Sundays and the holidays listed below are skipped.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ms-savpen">Late payment penalty (%)</Label>
            <NumInput
              id="ms-savpen"
              min="0"
              step="0.01"
              value={s.savingPenaltyPercent}
              onValue={(n) => patch({ savingPenaltyPercent: n })}
            />
            <p className="text-xs text-muted-foreground">
              Penalty = this % × the unpaid saving balance. Shown on the member&apos;s balance and
              statement.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ms-minsav2">Minimum saving (per month, mandatory)</Label>
            <NumInput
              id="ms-minsav2"
              min="0"
              step="0.01"
              value={s.minSavingsAmount}
              onValue={(n) => patch({ minSavingsAmount: n })}
            />
            <p className="text-xs text-muted-foreground">
              At the start of every month each active member owes this amount — it appears as a
              liability with Paid / Unpaid status in Member Balance.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Holidays — skipped when counting grace days */}
      <Card className="mb-6">
        <CardHeader className="border-b">
          <CardTitle className="text-center text-sm font-bold tracking-wide">
            HOLIDAYS (SKIPPED IN GRACE DAYS)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <p className="text-xs text-muted-foreground">
            Grace days for late saving and loan payments are counted as business days — weekends
            and the holiday dates listed here are not counted.
          </p>
          <div className="flex items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor="ms-holiday">Add holiday date</Label>
              <Input
                id="ms-holiday"
                type="date"
                value={holidayInput}
                onChange={(e) => setHolidayInput(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!holidayInput) return toast.error('Choose a date first')
                if ((s.holidays ?? []).includes(holidayInput))
                  return toast.error('That date is already listed')
                patch({ holidays: [...(s.holidays ?? []), holidayInput].sort() })
                setHolidayInput('')
              }}
            >
              <Plus className="size-4" /> Add
            </Button>
          </div>
          {(s.holidays ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No holidays configured.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(s.holidays ?? []).map((h) => (
                <span
                  key={h}
                  className="inline-flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1 text-sm"
                >
                  {fmtDate(h)}
                  <button
                    type="button"
                    aria-label={`Remove ${h}`}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      patch({ holidays: (s.holidays ?? []).filter((x) => x !== h) })
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Community contributions */}
      <Card className="mb-6">
        <CardHeader className="flex-row items-center justify-between border-b">
          <CardTitle className="text-sm font-bold tracking-wide">COMMUNITY CONTRIBUTIONS</CardTitle>
          <Button size="sm" onClick={() => setCcOpen(true)}>
            <Plus className="size-4" /> Add item
          </Button>
        </CardHeader>
        <CardContent className="pt-6">
          {contributions.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No community contributions yet — add items like annual fees, welfare fund, or
              insurance.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="max-md:hidden">Description</TableHead>
                  <TableHead className="text-right">Amount (TZS)</TableHead>
                  <TableHead className="max-lg:hidden">Account</TableHead>
                  <TableHead>Frequency</TableHead>
                  <TableHead>Mandatory</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contributions.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell className="max-md:hidden">{c.description || '—'}</TableCell>
                    <TableCell className="nums text-right">{fmtMoney(c.amount)}</TableCell>
                    <TableCell className="max-lg:hidden">
                      {db.accounts.find((a) => a.id === c.accountId)?.name ?? '—'}
                    </TableCell>
                    <TableCell>{c.frequency === 'monthly' ? 'Per month' : 'Once'}</TableCell>
                    <TableCell>
                      <span
                        className={
                          c.mandatory
                            ? 'rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600'
                            : 'rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground'
                        }
                      >
                        {c.mandatory ? 'Mandatory' : 'Optional'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setCcToDelete(c)}
                        aria-label="Delete contribution"
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Bottom save bar (page is long) */}
      <div className="mb-6 flex items-center justify-end gap-3">
        {dirty && <span className="text-sm text-amber-600">Unsaved changes</span>}
        <Button onClick={saveAll} disabled={!dirty}>
          <Save className="size-4" /> Save settings
        </Button>
      </div>

      {/* Register interest rate dialog */}
      <Dialog open={rateOpen} onOpenChange={setRateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Register interest rate</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitRate} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ir-name">Rate name *</Label>
              <Input
                id="ir-name"
                value={rName}
                onChange={(e) => setRName(e.target.value)}
                placeholder="e.g. Standard loan, Business loan"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ir-rate">Rate (% per month) *</Label>
              <Input
                id="ir-rate"
                type="number"
                min="0"
                step="0.01"
                value={rRate}
                onChange={(e) => setRRate(e.target.value)}
                placeholder="e.g. 5"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ir-min">Min loan amount (TZS)</Label>
                <Input
                  id="ir-min"
                  type="number"
                  min="0"
                  value={rMin}
                  onChange={(e) => setRMin(e.target.value)}
                  placeholder="0 = no minimum"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ir-max">Max loan amount (TZS)</Label>
                <Input
                  id="ir-max"
                  type="number"
                  min="0"
                  value={rMax}
                  onChange={(e) => setRMax(e.target.value)}
                  placeholder="0 = no maximum"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Plus className="size-4" /> Register rate
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add community contribution dialog */}
      <Dialog open={ccOpen} onOpenChange={setCcOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add community contribution</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitContribution} className="form-lg space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cc-name">Name *</Label>
              <Input
                id="cc-name"
                value={ccForm.name}
                onChange={(e) => setCcForm({ ...ccForm, name: e.target.value })}
                placeholder="e.g. Welfare fund, Annual fee"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cc-desc">Description</Label>
              <Input
                id="cc-desc"
                value={ccForm.description}
                onChange={(e) => setCcForm({ ...ccForm, description: e.target.value })}
                placeholder="Optional note"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Amount (TZS) *</Label>
                <NumInput
                  min="0"
                  step="0.01"
                  value={ccForm.amount}
                  onValue={(n) => setCcForm({ ...ccForm, amount: n })}
                />
              </div>
              <div className="space-y-2">
                <Label>Frequency *</Label>
                <Select
                  value={ccForm.frequency}
                  onValueChange={(v) =>
                    setCcForm({ ...ccForm, frequency: v as CommunityContribution['frequency'] })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Per month</SelectItem>
                    <SelectItem value="once">At once</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Chart of account (liability — credited on payment) *</Label>
              <Select
                value={ccForm.accountId}
                onValueChange={(v) => setCcForm({ ...ccForm, accountId: v })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="e.g. Customer Deposits, Member Savings" />
                </SelectTrigger>
                <SelectContent>
                  {incomeAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} · {a.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={ccForm.mandatory}
                onCheckedChange={(v) => setCcForm({ ...ccForm, mandatory: v === true })}
              />
              Mandatory — every member must pay (appears as a liability in Member Balance)
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCcOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Plus className="size-4" /> Add contribution
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={ccToDelete !== null}
        onOpenChange={(o) => !o && setCcToDelete(null)}
        title={`Delete "${ccToDelete?.name ?? ''}"?`}
        description="Unpaid member liabilities for this contribution will be removed; payments already made stay recorded."
        onConfirm={() => {
          if (ccToDelete) {
            deleteContribution(ccToDelete.id)
            toast.success('Contribution deleted')
          }
          setCcToDelete(null)
        }}
      />

      <ConfirmDialog
        open={toDeleteRate !== null}
        onOpenChange={(o) => !o && setToDeleteRate(null)}
        title="Delete this interest rate?"
        description={`"${toDeleteRate?.name ?? ''}" will be removed. Loans already issued keep their rate.`}
        onConfirm={() => {
          if (toDeleteRate) {
            deleteInterestRate(toDeleteRate.id)
            toast.success('Interest rate deleted')
          }
          setToDeleteRate(null)
        }}
      />
    </div>
  )
}
