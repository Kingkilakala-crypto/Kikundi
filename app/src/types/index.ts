export type MemberRole = 'member' | 'chairperson' | 'secretary' | 'accountant'

export interface Member {
  id: string
  name: string
  phone: string // also the login id
  nationalId: string
  joinedAt: string // ISO date
  active: boolean
  role: MemberRole // permission level in the system ('member' = view-only)
  password?: string // SHA-256 hash of the login password — never stored in plain text
}

export interface ShareTransaction {
  id: string
  memberId: string
  date: string // ISO date
  shares: number
  pricePerShare: number
  depositAccountId?: string // bank/cash account the money was paid into
}

export interface Repayment {
  id: string
  date: string // ISO date
  amount: number
  note?: string
}

export type LoanApproval = 'pending' | 'approved' | 'rejected'

/** Each guarantor's answer to a loan application — the application reaches the
 *  approval queue only after every guarantor has accepted. */
export type GuarantorConsent = Record<string, 'pending' | 'accepted' | 'rejected'>
export type MemberConsent = Record<string, 'pending' | 'accepted' | 'rejected'>

export interface Loan {
  id: string
  memberId: string
  principal: number
  monthlyRate: number // flat monthly interest rate, e.g. 5 means 5% per month
  termMonths: number
  issuedAt: string // ISO date
  purpose: string
  approval: LoanApproval // applications wait for approval before becoming active loans
  disbursedAt?: string // ISO date — set when the approved loan is paid out
  specialLoan?: boolean // above the member's combined loan limit; requires member consent
  memberConsent?: MemberConsent // keyed by active member id at application time
  applicationForm?: Attachment // applicant's PDF loan form
  guarantorIds?: string[] // member ids, max from microfinance settings
  guarantorConsent?: GuarantorConsent // keyed by guarantor member id
  waivedInterest?: number // interest forgiven (member could not pay)
  waivedPenalty?: number // late penalty forgiven
  badDebtAt?: string // ISO date the loan was declared bad debt (written off)
  repayments: Repayment[]
}

export interface StaffMember {
  id: string
  name: string
  role: string
  phone: string
  email: string
  salary: number
  hiredAt: string // ISO date
  active: boolean
}

export type AccountType =
  | 'Cash and cash equivalents'
  | 'Accounts receivable (A/R)'
  | 'Current assets'
  | 'Fixed assets'
  | 'Non-current assets'
  | 'Credit card'
  | 'Accounts payable (A/P)'
  | 'Current liabilities'
  | 'Non-current liabilities'
  | "Owner's equity"
  | 'Income'
  | 'Other income'
  | 'Cost of sales'
  | 'Expenses'
  | 'Other expense'

export interface Account {
  id: string
  name: string
  type: AccountType
  detailType: string
  parentId: string | null // set when this is a sub-account
  group: string
  number?: string // account number (only when the feature is turned on)
  description?: string // account description (only when the feature is turned on)
  active: boolean
  createdAt: string // ISO date
  // legacy fields from v1 (kept so old saved data keeps working)
  category?: string
  openingBalance?: number
  asOfDate?: string
}

export interface JournalLine {
  id: string
  accountId: string
  debit: number
  credit: number
  name?: string // payee — customer or supplier
  description?: string // line description (when the feature is turned on)
}

/** A file attached to a payment — picture or PDF, stored as a data URL. */
export interface Attachment {
  name: string
  type: string // MIME type (image/* or application/pdf)
  dataUrl: string
}

export interface JournalEntry {
  id: string
  date: string // ISO date
  reference: string
  memo: string
  lines: JournalLine[]
  source: 'manual' | 'expense' | 'recurring' | 'loan' | 'share'
  // link back to the business record this entry was created from (for receipt edit/delete)
  refKind?: 'repayment' | 'obligation' | 'fine' | 'disbursement' | 'interest-accrual' | 'bad-debt' | 'share'
  groupId?: string // links journal entries created by a single payment/action
  refId?: string
  lateFine?: boolean // this OBL entry paid a late fine (so reversal adjusts penaltyPaid too)
  attachment?: Attachment // receipt/voucher file attached to the payment
  createdAt: string // ISO date
}

export type RecurringInterval = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface RecurringTemplate {
  id: string
  name: string // template name
  interval: RecurringInterval
  every: number // every N intervals
  startDate: string // ISO date of first future run
  endType: 'none' | 'date'
  endDate?: string
  nextDue: string // ISO date
  reference: string
  memo: string
  lines: Omit<JournalLine, 'id'>[]
  createdAt: string
}

export interface GeneralSettings {
  orgName: string
  phone: string
  email: string
  address: string
  regNumber: string // registration number
  tin: string // tax identification number
  foundedAt: string // ISO date
  chairperson: string
  logo?: string // image data URL shown in the sidebar brand
}

/** The group's admin account — created on the setup page, logs in with phone + password. */
export interface AdminAccount {
  fullName: string
  phone: string // used to log in
  email: string // receives the verification code
  password: string // SHA-256 hash, never plain text
  createdAt: string // ISO date
}

export type InterestFormula = 'reducing' | 'flat'
export type PaymentMode = 'amortized' | 'per-term'
export type PenaltyCalcType = 'percentage' | 'fixed'
export type PenaltyType = 'per-day' | 'per-week' | 'per-month' | 'one-time'

export interface MicrofinanceSettings {
  interestFormula: InterestFormula
  par: number // Portfolio at Risk threshold (days)
  saccosVicoba: boolean
  loanApprovalLevels: number // 0 = no approval needed
  overdueReminderDays: number // days before overdue to remind
  minSavingsAmount: number
  amountPerShare: number
  maxLoanAmount: number // maximum combined loan amount in TZS (0 = no limit)
  minShareAmount: number
  repaymentScheduleEdit: boolean
  disburseToCustomerDeposits: boolean
  rescheduleFlatRate: boolean
  repaymentAutoPost: boolean
  disburseMultipleBanks: boolean
  corporateLoansInitialAmount: number
  showLoanProvision: boolean
  unpaidTermsStopInterest: number
  penaltyAfterDueDays: number
  guarantorSingleLoan: boolean
  clearPrincipalFirst: boolean
  recalcLoanAfterPayment: boolean
  allowLoanOverpay: boolean
  allowRestructuringApprovals: boolean
  collectFutureInterest: boolean
  customerApprovalLevels: number
  // loan payment settings
  paymentMode: PaymentMode
  payInterestBeforeDueDays: number
  // loan penalty calculation settings
  chargePenalty: boolean
  penaltyCalcType: PenaltyCalcType
  penaltyInterest: number // % or fixed amount depending on penaltyCalcType
  penaltyType: PenaltyType
  minGuarantors: number // minimum guarantors required per loan application (0 = guarantors optional)
  // monthly saving (serving) penalty calculation
  savingPenaltyGraceDays: number // grace days after the due date before penalty applies (business days)
  savingPenaltyPercent: number // % of the unpaid balance
  holidays: string[] // ISO dates (YYYY-MM-DD) skipped when counting grace days
}

export interface InterestRate {
  id: string
  name: string
  rate: number // % per month
  minAmount: number // 0 = no lower bound
  maxAmount: number // 0 = no upper bound
  active: boolean
  createdAt: string
}

export type ContactKind = 'supplier' | 'customer'

export interface Contact {
  id: string
  kind: ContactKind
  name: string
  phone: string
  email: string
  address: string
  createdAt: string
}

export type ObligationKind = 'saving' | 'contribution' | 'fine' | 'penalty' | 'interest' | 'loan' | 'other'

/** A mandatory liability attached to a member (monthly saving or community contribution). */
export interface Obligation {
  id: string
  memberId: string
  kind: ObligationKind
  itemId?: string // community contribution id when kind = 'contribution'
  loanId?: string // linked loan when kind = 'loan' | 'interest'
  label: string // e.g. "Monthly saving — Nov 2026"
  period: string // YYYY-MM ('once' contributions use the creation month)
  date?: string // ISO date the liability was recorded (manual liabilities)
  amount: number // base amount due
  paid: number // amount paid so far
  penaltyPaid?: number // late fine already paid on this obligation (kept visible, shown in black)
  lateFinePaidSeparately?: boolean // migration marker for payments that must not reduce the base amount
  penaltyRemoved?: number // assessed late fine removed from the member's liability
  createdAt: string
}

export interface LiabilityRemovalSelection {
  obligationId: string
  type: 'liability' | 'latefine'
}

export interface LiabilityRemoval {
  id: string
  obligationId: string
  memberId: string
  memberName: string
  kind: ObligationKind | 'latefine'
  label: string
  period: string
  itemId?: string
  amount: number
  reason: string
  removedAt: string
}

export type AuditAction = 'created' | 'updated' | 'deleted' | 'removed' | 'edited' | 'login' | 'logout'

export interface AuditLog {
  id: string
  timestamp: string
  actorId?: string
  actorName: string
  actorRole: string
  action: AuditAction
  entity: string
  entityId?: string
  target: string
  details: string
  reason?: string
  amount?: number
  sourceId?: string
  memberId?: string
  obligationKind?: ObligationKind
  itemId?: string
  previousPeriod?: string
  before?: string
  after?: string
}

export type ContributionFrequency = 'monthly' | 'once'

export interface CommunityContribution {
  id: string
  name: string
  description: string
  amount: number
  accountId: string // income account credited when paid
  frequency: ContributionFrequency
  mandatory: boolean // mandatory items create a liability in every member's balance
  active: boolean
  createdAt: string
}

export interface Database {
  members: Member[]
  shares: ShareTransaction[]
  loans: Loan[]
  staff: StaffMember[]
  accounts: Account[]
  journal: JournalEntry[]
  recurring: RecurringTemplate[]
  contacts: Contact[]
  settings: {
    general: GeneralSettings
    microfinance: MicrofinanceSettings
  }
  interestRates: InterestRate[]
  obligations: Obligation[]
  contributions: CommunityContribution[]
  pendingPayments: PendingPayment[]
  liabilityRemovals: LiabilityRemoval[]
  auditLogs: AuditLog[]
  admin?: AdminAccount
}

/** A payment recorded by a normal member — not posted to the books until an
 *  elevated role (accountant/chairperson/secretary) approves it. */
export interface PendingPayment {
  id: string
  createdBy: string // member id of the normal member who recorded it
  createdAt: string
  payType: 'loan' | 'saving' | 'latefine' | 'fine' | 'contribution' | 'other'
  memberId: string // the member whose payment this is
  loanId?: string // when payType = 'loan'
  obligationId?: string // when payType = 'saving' | 'latefine' | 'fine' | 'contribution' | 'other'
  amount: number
  date: string // ISO date
  depositAccountId?: string
  description?: string
  attachment?: Attachment
}
