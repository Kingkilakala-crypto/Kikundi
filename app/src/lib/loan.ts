import type { Loan, MicrofinanceSettings, Obligation } from '@/types'
import { addBusinessDays } from '@/lib/obligations'

export function loanInterest(loan: Loan): number {
  return loan.principal * (loan.monthlyRate / 100) * loan.termMonths
}

export function loanTotalDue(loan: Loan): number {
  return loan.principal + loanInterest(loan)
}

export function loanRepaid(loan: Loan): number {
  return loan.repayments.reduce((sum, r) => sum + r.amount, 0)
}

/** Outstanding principal, excluding interest and loans that were rejected or written off. */
export function loanPrincipalOutstanding(loan: Loan): number {
  if (loan.approval === 'rejected' || loan.badDebtAt) return 0
  const principalPaid = Math.max(0, loanRepaid(loan) - loanInterest(loan))
  return Math.max(0, loan.principal - principalPaid)
}

/**
 * Unpaid balances of liabilities (added loan balance / interest / penalty)
 * that were linked to this loan from the member statement.
 */
export function loanAddedCharges(loan: Loan, obligations: Obligation[] = []): number {
  return obligations
    .filter(
      (o) =>
        o.loanId === loan.id &&
        (o.kind === 'loan' || o.kind === 'interest' || o.kind === 'penalty'),
    )
    .reduce((s, o) => s + Math.max(0, o.amount - o.paid), 0)
}

export function loanOutstanding(loan: Loan, obligations: Obligation[] = []): number {
  if (loan.badDebtAt) return 0 // written off
  return (
    Math.max(0, loanTotalDue(loan) - (loan.waivedInterest ?? 0) - loanRepaid(loan)) +
    loanAddedCharges(loan, obligations)
  )
}

/** Interest the member has paid so far (interest is always settled before principal). */
export function loanInterestPaid(loan: Loan): number {
  return Math.min(loanRepaid(loan), loanInterest(loan))
}

/** Interest still owed (after payments and waivers). */
export function loanInterestDue(loan: Loan): number {
  return Math.max(0, loanInterest(loan) - loanInterestPaid(loan) - (loan.waivedInterest ?? 0))
}

/** Amounts already paid toward loan-linked liabilities (added loan/interest/penalty). */
export function loanChargesPaid(loan: Loan, obligations: Obligation[] = []): number {
  return obligations
    .filter(
      (o) =>
        o.loanId === loan.id &&
        (o.kind === 'loan' || o.kind === 'interest' || o.kind === 'penalty'),
    )
    .reduce((s, o) => s + o.paid, 0)
}

/**
 * Late-payment penalty on an overdue loan: once the loan's due date plus
 * `savingPenaltyGraceDays` business days (weekends and holidays skipped) has
 * passed, penalty = percent × current outstanding balance.
 */
export function loanLatePenalty(
  loan: Loan,
  obligations: Obligation[],
  s: MicrofinanceSettings,
  today: string,
): number {
  if (!loan.disbursedAt || s.savingPenaltyPercent <= 0) return 0
  const outstanding = loanOutstanding(loan, obligations)
  if (outstanding <= 0) return 0
  if (loan.badDebtAt) return 0
  const deadline = addBusinessDays(loanDueDate(loan), s.savingPenaltyGraceDays, s.holidays ?? [])
  if (today <= deadline) return 0
  return Math.max(
    0,
    Math.round((s.savingPenaltyPercent / 100) * outstanding) - (loan.waivedPenalty ?? 0),
  )
}

export function loanDueDate(loan: Loan): Date {
  const d = new Date(loan.issuedAt)
  d.setMonth(d.getMonth() + loan.termMonths)
  return d
}

export type LoanStatus = 'completed' | 'overdue' | 'active'

export function loanStatus(loan: Loan, obligations: Obligation[] = []): LoanStatus {
  if (loanOutstanding(loan, obligations) <= 0) return 'completed'
  if (loanDueDate(loan).getTime() < Date.now()) return 'overdue'
  return 'active'
}

/** Full lifecycle stage of a loan, from application to completion. */
export type LoanStage =
  | 'bad debt'
  | 'awaiting member consent'
  | 'awaiting guarantors'
  | 'pending approval'
  | 'rejected'
  | 'awaiting disbursement'
  | 'active'
  | 'overdue'
  | 'completed'

/** True when the loan has no guarantors, or every guarantor has accepted. */
export function guarantorsDecided(loan: Loan): boolean {
  const c = loan.guarantorConsent
  if (!c) return true
  return Object.values(c).every((v) => v === 'accepted')
}

export function specialLoanConsentReached(
  consent: Loan['memberConsent'],
  decision: 'accepted' | 'rejected',
): boolean {
  const votes = Object.values(consent ?? {})
  if (votes.length === 0) return false
  const requiredVotes = Math.ceil((votes.length * 3) / 5)
  return votes.filter((vote) => vote === decision).length >= requiredVotes
}

/** Special loans need at least 60% acceptance from members listed at application time. */
export function specialLoanMembersAccepted(loan: Loan): boolean {
  if (!loan.specialLoan) return true
  return specialLoanConsentReached(loan.memberConsent, 'accepted')
}

export function specialLoanMembersRejected(loan: Loan): boolean {
  return loan.specialLoan === true && specialLoanConsentReached(loan.memberConsent, 'rejected')
}

export function specialLoanConsentDecided(loan: Loan): boolean {
  return !loan.specialLoan || specialLoanMembersAccepted(loan) || specialLoanMembersRejected(loan)
}

export function loanStage(loan: Loan, obligations: Obligation[] = []): LoanStage {
  if (loan.badDebtAt) return 'bad debt'
  if (loan.approval === 'pending') {
    if (!specialLoanMembersAccepted(loan)) return 'awaiting member consent'
    return guarantorsDecided(loan) ? 'pending approval' : 'awaiting guarantors'
  }
  if (loan.approval === 'rejected') return 'rejected'
  if (!loan.disbursedAt) return 'awaiting disbursement'
  return loanStatus(loan, obligations)
}

export function loanProgress(loan: Loan): number {
  const due = loanTotalDue(loan)
  if (due <= 0) return 0
  return Math.min(100, Math.round((loanRepaid(loan) / due) * 100))
}
