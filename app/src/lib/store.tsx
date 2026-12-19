import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import type {
  Account,
  AdminAccount,
  Attachment,
  AuditLog,
  CommunityContribution,
  Contact,
  Database,
  GeneralSettings,
  InterestRate,
  JournalEntry,
  LiabilityRemoval,
  LiabilityRemovalSelection,
  Loan,
  Member,
  MicrofinanceSettings,
  Obligation,
  PendingPayment,
  RecurringInterval,
  RecurringTemplate,
  Repayment,
  ShareTransaction,
  StaffMember,
} from '@/types'
import { fmtMoney, todayISO, uid } from '@/lib/format'
import { DEFAULT_ACCOUNTS, LEGACY_TYPE_MAP } from '@/lib/accounting'
import {
  guarantorsDecided,
  loanInterestDue,
  loanLatePenalty,
  loanOutstanding,
  specialLoanMembersAccepted,
  specialLoanMembersRejected,
} from '@/lib/loan'
import { obligationPenalty } from '@/lib/obligations'
import { CLOUD_SESSION_REPLACED_EVENT, loadSession, ROLE_LABELS, type StoredSession } from '@/lib/auth'
import {
  cloudFlushPendingSave,
  cloudLoad,
  cloudSaveDebounced,
  cloudSessionValid,
  isCloudOn,
} from '@/lib/cloud'
import {
  dbKey,
  loadRegistry,
  migrateLegacyDb,
  newAccountId,
  registerAccount,
  renameAccount,
} from '@/lib/accounts'

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  orgName: 'Kikundi Microfinance',
  phone: '',
  email: '',
  address: '',
  regNumber: '',
  tin: '',
  foundedAt: '',
  chairperson: '',
}

export const DEFAULT_MICRO_SETTINGS: MicrofinanceSettings = {
  interestFormula: 'reducing',
  par: 30,
  saccosVicoba: true,
  loanApprovalLevels: 1,
  overdueReminderDays: 5,
  minSavingsAmount: 0,
  amountPerShare: 0,
  maxLoanAmount: 0,
  minShareAmount: 0,
  repaymentScheduleEdit: false,
  disburseToCustomerDeposits: false,
  rescheduleFlatRate: false,
  repaymentAutoPost: false,
  disburseMultipleBanks: false,
  corporateLoansInitialAmount: 0,
  showLoanProvision: false,
  unpaidTermsStopInterest: 0,
  penaltyAfterDueDays: 0,
  guarantorSingleLoan: false,
  clearPrincipalFirst: false,
  recalcLoanAfterPayment: false,
  allowLoanOverpay: false,
  allowRestructuringApprovals: false,
  collectFutureInterest: false,
  customerApprovalLevels: 0,
  paymentMode: 'amortized',
  payInterestBeforeDueDays: 7,
  chargePenalty: false,
  penaltyCalcType: 'percentage',
  penaltyInterest: 0,
  penaltyType: 'per-day',
  minGuarantors: 0,
  savingPenaltyGraceDays: 5,
  savingPenaltyPercent: 0,
  holidays: [],
}

const emptyDb: Database = {
  members: [],
  shares: [],
  loans: [],
  staff: [],
  accounts: [],
  journal: [],
  recurring: [],
  contacts: [],
  settings: {
    general: DEFAULT_GENERAL_SETTINGS,
    microfinance: DEFAULT_MICRO_SETTINGS,
  },
  interestRates: [],
  obligations: [],
  contributions: [],
  pendingPayments: [],
  liabilityRemovals: [],
  auditLogs: [],
}

/** The default chart of accounts materialized with fresh ids. */
function defaultAccounts(): Account[] {
  return DEFAULT_ACCOUNTS.map((a) => ({
    ...a,
    id: uid(),
    parentId: null,
    createdAt: todayISO(),
  }))
}

/** A clean database — the default chart of accounts is always present. */
export function freshDb(): Database {
  return { ...emptyDb, accounts: defaultAccounts() }
}

export function advanceDate(iso: string, interval: RecurringInterval, every: number): string {
  // build and format in LOCAL time — toISOString() would shift the day (UTC)
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (interval === 'daily') dt.setDate(dt.getDate() + every)
  else if (interval === 'weekly') dt.setDate(dt.getDate() + 7 * every)
  else if (interval === 'monthly') dt.setMonth(dt.getMonth() + every)
  else dt.setFullYear(dt.getFullYear() + every)
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${dt.getFullYear()}-${mm}-${dd}`
}

/** Upgrade accounts saved with the old 10-type system to the new QuickBooks-style types. */
function migrateAccount(a: Account): Account {
  const migratedType = (LEGACY_TYPE_MAP[a.type as string] ?? a.type) as Account['type']
  return {
    ...a,
    type: migratedType,
    detailType: a.detailType || migratedType,
    parentId: a.parentId ?? null,
  }
}

/** Find an account by name, falling back to the first active account of the given type. */
function findAccount(db: Database, name: string, type: Account['type']): Account | undefined {
  return (
    db.accounts.find((a) => a.name === name) ??
    db.accounts.find((a) => a.type === type && a.active && !a.parentId)
  )
}

/** Build a balanced auto journal entry, or null when the needed accounts don't exist yet. */
function autoEntry(
  db: Database,
  opts: {
    date: string
    prefix: string
    memo: string
    source: JournalEntry['source']
    lines: { account: Account | undefined; debit: number; credit: number }[]
  },
): JournalEntry | null {
  if (opts.lines.some((l) => !l.account || (l.debit === 0 && l.credit === 0))) return null
  const seq = db.journal.filter((e) => e.reference.startsWith(opts.prefix)).length + 1
  return {
    id: uid(),
    date: opts.date,
    reference: `${opts.prefix}-${String(seq).padStart(3, '0')}`,
    memo: opts.memo,
    source: opts.source,
    createdAt: todayISO(),
    lines: opts.lines.map((l) => ({
      id: uid(),
      accountId: l.account!.id,
      debit: l.debit,
      credit: l.credit,
    })),
  }
}

/** Find an account by name, creating it (with an optional parent) when missing. */
function ensureAccount(
  accounts: Account[],
  opts: { name: string; type: Account['type']; parentName?: string; group?: string },
): { accounts: Account[]; account: Account } {
  const found = accounts.find((a) => a.name === opts.name)
  if (found) return { accounts, account: found }
  const parent = opts.parentName ? accounts.find((a) => a.name === opts.parentName) : undefined
  const account: Account = {
    id: uid(),
    name: opts.name,
    type: opts.type,
    detailType: opts.type,
    parentId: parent?.id ?? null,
    group: opts.group ?? 'Operating',
    active: true,
    createdAt: todayISO(),
  }
  return { accounts: [...accounts, account], account }
}

/** Normalize any partially-complete database object into a valid Database. */
/** Apply a payment to an obligation and post its OBL journal entry. Shared by payObligation and addRepayment. */
function applyObligationPayment(
  d: Database,
  obligationId: string,
  amount: number,
  date: string,
  depositAccountId?: string,
  groupId?: string,
  asLateFine?: boolean,
  attachment?: Attachment,
): Database {
  const obl = d.obligations.find((o) => o.id === obligationId)
  if (!obl || amount <= 0) return d
  const paymentAmount = asLateFine
    ? Math.min(amount, obligationPenalty(obl, d.settings.microfinance, date))
    : amount
  if (paymentAmount <= 0) return d
  const member = d.members.find((m) => m.id === obl.memberId)
  const cash =
    d.accounts.find((a) => a.id === depositAccountId) ??
    findAccount(d, 'Cash on Hand', 'Cash and cash equivalents')
  let accounts = d.accounts
  let creditAcc: Account | undefined
  if (asLateFine) {
    const res = ensureAccount(accounts, {
      name: 'Penalty Income',
      type: 'Other income',
      parentName: 'Other Income',
    })
    accounts = res.accounts
    creditAcc = res.account
  } else if (obl.kind === 'saving') {
    creditAcc = findAccount(d, 'Member Savings', 'Current liabilities')
  } else if (obl.kind === 'contribution' && obl.itemId) {
    creditAcc =
      d.accounts.find(
        (a) => a.id === d.contributions.find((c) => c.id === obl.itemId)?.accountId,
      ) ?? findAccount(d, 'Member Savings', 'Current liabilities')
  } else if (obl.kind === 'contribution') {
    const res = ensureAccount(accounts, {
      name: 'Member Contributions',
      type: "Owner's equity",
      parentName: 'Member Share Capital',
    })
    accounts = res.accounts
    creditAcc = res.account
  } else if (obl.kind === 'interest') {
    creditAcc = findAccount(d, 'Loan Interest Income', 'Other income')
  } else if (obl.kind === 'loan') {
    creditAcc = findAccount(d, 'Member Loans Receivable', 'Accounts receivable (A/R)')
  } else if (obl.kind === 'fine') {
    const res = ensureAccount(accounts, {
      name: 'Fine Income',
      type: 'Other income',
      parentName: 'Other Income',
    })
    accounts = res.accounts
    creditAcc = res.account
  } else if (obl.kind === 'penalty') {
    const res = ensureAccount(accounts, {
      name: 'Penalty Income',
      type: 'Other income',
      parentName: 'Other Income',
    })
    accounts = res.accounts
    creditAcc = res.account
  } else {
    creditAcc = findAccount(d, 'Other Income', 'Other income')
  }
  const entry = autoEntry(d, {
    date,
    prefix: 'OBL',
    memo: `${obl.label} — ${member?.name ?? 'member'}`,
    source: 'manual',
    lines: [
      { account: cash, debit: paymentAmount, credit: 0 },
      { account: creditAcc, debit: 0, credit: paymentAmount },
    ],
  })
  if (entry) {
    entry.refKind = 'obligation'
    entry.refId = obligationId
    entry.groupId = groupId ?? uid()
    if (asLateFine) entry.lateFine = true
    if (attachment) entry.attachment = attachment
  }
  return {
    ...d,
    accounts,
    obligations: d.obligations.map((o) =>
      o.id === obligationId
        ? {
            ...o,
            paid: asLateFine ? o.paid : o.paid + paymentAmount,
            penaltyPaid: asLateFine ? (o.penaltyPaid ?? 0) + paymentAmount : o.penaltyPaid,
            lateFinePaidSeparately: true,
          }
        : o,
    ),
    journal: entry ? [...d.journal, entry] : d.journal,
  }
}

/**
 * Record a loan payment. Allocation order: added interest liabilities, the loan's own
 * interest, added penalty liabilities, added principal liabilities, then the loan principal.
 * All journal entries created share one groupId so the payment shows as a single receipt.
 */
function applyRepayment(
  d: Database,
  loanId: string,
  r: { date: string; amount: number },
  depositAccountId?: string,
  attachment?: Attachment,
): Database {
  if (r.amount <= 0) return d
  if (!d.loans.some((l) => l.id === loanId)) return d
  let state = d
  const gid = uid()
  let remaining = r.amount
  let att = attachment

  // 1+3+4. loan-linked liabilities in order: interest, penalty, added principal
  for (const kind of ['interest', 'penalty', 'loan'] as const) {
    const linked = state.obligations
      .filter((o) => o.loanId === loanId && o.kind === kind && o.amount - o.paid > 0)
      .sort((a, b) => (a.date ?? a.createdAt).localeCompare(b.date ?? b.createdAt))
    for (const obl of linked) {
      if (remaining <= 0) break
      const pay = Math.min(remaining, obl.amount - obl.paid)
      state = applyObligationPayment(state, obl.id, pay, r.date, depositAccountId, gid, undefined, att)
      att = undefined
      remaining -= pay
    }
  }
  if (remaining <= 0) return state

  // 2+5. the loan itself: interest first, principal last
  const loan = state.loans.find((l) => l.id === loanId)!
  const member = state.members.find((m) => m.id === loan.memberId)
  const totalInterest = loan.principal * (loan.monthlyRate / 100) * loan.termMonths
  const paidBefore = loan.repayments.reduce((s, x) => s + x.amount, 0)
  const interestPaidBefore = Math.min(paidBefore, totalInterest)
  const interestPart = Math.min(
    remaining,
    Math.max(0, totalInterest - (loan.waivedInterest ?? 0) - interestPaidBefore),
  )
  const principalPart = remaining - interestPart
  const cash =
    state.accounts.find((a) => a.id === depositAccountId) ??
    findAccount(state, 'Cash on Hand', 'Cash and cash equivalents')
  const receivable = findAccount(state, 'Member Loans Receivable', 'Accounts receivable (A/R)')
  // interest was already recognised as income at disbursement — paying it now clears Interest Receivable
  const interestAcc = findAccount(state, 'Accrued Interest', 'Current assets')
  const lines = [
    { account: cash, debit: remaining, credit: 0 },
    { account: interestPart > 0 ? interestAcc : cash, debit: 0, credit: interestPart },
    { account: principalPart > 0 ? receivable : cash, debit: 0, credit: principalPart },
  ].filter((l) => l.debit > 0 || l.credit > 0)
  const entry = autoEntry(state, {
    date: r.date,
    prefix: 'PMT',
    memo: `Loan payment — ${member?.name ?? 'member'} (${loan.purpose || 'General loan'})`,
    source: 'loan',
    lines,
  })
  const repaymentId = uid()
  if (entry) {
    entry.refKind = 'repayment'
    entry.refId = repaymentId
    entry.groupId = gid
    if (att) entry.attachment = att
  }
  return {
    ...state,
    loans: state.loans.map((l) =>
      l.id === loanId
        ? { ...l, repayments: [...l.repayments, { ...r, amount: remaining, id: repaymentId }] }
        : l,
    ),
    journal: entry ? [...state.journal, entry] : state.journal,
  }
}

/** Post a stand-alone fine receipt (FINE entry). refId carries the member id. */
function applyFinePayment(
  d: Database,
  memberId: string,
  amount: number,
  date: string,
  description: string,
  depositAccountId?: string,
): Database {
  if (amount <= 0) return d
  const member = d.members.find((m) => m.id === memberId)
  const cash =
    d.accounts.find((a) => a.id === depositAccountId) ??
    findAccount(d, 'Cash on Hand', 'Cash and cash equivalents')
  const res = ensureAccount(d.accounts, {
    name: 'Fine Income',
    type: 'Other income',
    parentName: 'Other Income',
  })
  const entry = autoEntry(d, {
    date,
    prefix: 'FINE',
    memo: `Fine — ${member?.name ?? 'member'}${description ? ` · ${description}` : ''}`,
    source: 'manual',
    lines: [
      { account: cash, debit: amount, credit: 0 },
      { account: res.account, debit: 0, credit: amount },
    ],
  })
  if (entry) {
    entry.refKind = 'fine'
    entry.refId = memberId
    entry.groupId = uid()
  }
  return { ...d, accounts: res.accounts, journal: entry ? [...d.journal, entry] : d.journal }
}

/** Reverse every journal entry of one payment group (repayments, obligation payments, fines). */
function reverseReceiptGroup(d: Database, entryIdOrGroupId: string): Database {
  const anchor = d.journal.find(
    (e) => e.id === entryIdOrGroupId || e.groupId === entryIdOrGroupId,
  )
  const gid = anchor?.groupId ?? entryIdOrGroupId
  const entries = d.journal.filter((e) => e.id === gid || (e.groupId !== undefined && e.groupId === gid))
  if (entries.length === 0) return d
  const removeIds = new Set(entries.map((e) => e.id))
  let loans = d.loans
  let obligations = d.obligations
  for (const e of entries) {
    if (e.refKind === 'repayment' && e.refId) {
      loans = loans.map((l) => ({
        ...l,
        repayments: l.repayments.filter((r) => r.id !== e.refId),
      }))
    } else if (e.refKind === 'obligation' && e.refId) {
      const amt = e.lines.reduce((s, l) => s + l.debit, 0)
      obligations = obligations.map((o) =>
        o.id === e.refId
          ? {
              ...o,
              paid: e.lateFine ? o.paid : Math.max(0, o.paid - amt),
              penaltyPaid: e.lateFine ? Math.max(0, (o.penaltyPaid ?? 0) - amt) : o.penaltyPaid,
            }
          : o,
      )
    }
  }
  return { ...d, loans, obligations, journal: d.journal.filter((e) => !removeIds.has(e.id)) }
}

export function normalizeDb(parsed: Partial<Database>): Database {
  let journal = parsed.journal ?? []
  let accounts = (parsed.accounts ?? []).map(migrateAccount)
  const legacyObligationIds = new Set(
    (parsed.obligations ?? []).filter((o) => !o.lateFinePaidSeparately).map((o) => o.id),
  )
  const legacyLateFinePayments = new Map<string, number>()
  for (const entry of journal) {
    if (entry.refKind !== 'obligation' || !entry.refId || !entry.lateFine) continue
    const amount = entry.lines.reduce((sum, line) => sum + line.debit, 0)
    legacyLateFinePayments.set(
      entry.refId,
      (legacyLateFinePayments.get(entry.refId) ?? 0) + amount,
    )
  }
  const legacyLateFineEntryIds = new Set(
    journal
      .filter(
        (entry) =>
          entry.refKind === 'obligation' &&
          entry.refId &&
          entry.lateFine &&
          legacyObligationIds.has(entry.refId),
      )
      .map((entry) => entry.id),
  )
  if (legacyLateFineEntryIds.size > 0) {
    const res = ensureAccount(accounts, {
      name: 'Penalty Income',
      type: 'Other income',
      parentName: 'Other Income',
    })
    accounts = res.accounts
    journal = journal.map((entry) =>
      legacyLateFineEntryIds.has(entry.id)
        ? {
            ...entry,
            lines: entry.lines.map((line) =>
              line.credit > 0 ? { ...line, accountId: res.account.id } : line,
            ),
          }
        : entry,
    )
  }
  const obligations = (parsed.obligations ?? []).map((o) => {
    if (o.lateFinePaidSeparately) return o
    const legacyLateFinePaid = Math.max(
      o.penaltyPaid ?? 0,
      legacyLateFinePayments.get(o.id) ?? 0,
    )
    return {
      ...o,
      paid: Math.max(0, o.paid - legacyLateFinePaid),
      penaltyPaid: Math.max(o.penaltyPaid ?? 0, legacyLateFinePaid),
      lateFinePaidSeparately: true,
    }
  })
  const liabilityRemovals = parsed.liabilityRemovals ?? []
  const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : []
  return {
    // members saved before role-based access get the view-only 'member' role
    members: (parsed.members ?? []).map((m) => ({ ...m, role: m.role ?? 'member' })),
    shares: parsed.shares ?? [],
    // loans saved before the approval workflow are treated as already approved & disbursed
    loans: (parsed.loans ?? []).map((l) => ({
      ...l,
      approval: l.approval ?? 'approved',
      disbursedAt:
        l.disbursedAt ?? ((l.approval ?? 'approved') === 'approved' ? l.issuedAt : undefined),
    })),
    staff: parsed.staff ?? [],
    accounts,
    journal,
    recurring: parsed.recurring ?? [],
    contacts: parsed.contacts ?? [],
    settings: {
      general: { ...DEFAULT_GENERAL_SETTINGS, ...parsed.settings?.general },
      microfinance: (() => {
        // Drop retired settings keys from older saves.
        const legacy = { ...parsed.settings?.microfinance } as Partial<MicrofinanceSettings> & {
          maxGuarantors?: number
          maxLoanMultiple?: number
        }
        delete legacy.maxGuarantors
        // A savings multiplier cannot be safely converted to a fixed currency cap.
        delete legacy.maxLoanMultiple
        return { ...DEFAULT_MICRO_SETTINGS, ...legacy }
      })(),
    },
    interestRates: parsed.interestRates ?? [],
    obligations,
    contributions: parsed.contributions ?? [],
    pendingPayments: parsed.pendingPayments ?? [],
    liabilityRemovals,
    auditLogs,
    admin: parsed.admin,
  }
}

function auditActor(db: Database, session = loadSession()) {
  if (!session) return { actorId: undefined, actorName: 'System', actorRole: 'System' }
  const member = session.memberId
    ? db.members.find((item) => item.id === session.memberId)
    : undefined
  return {
    actorId: session.memberId ?? 'admin',
    actorName: session.role === 'master' ? db.admin?.fullName ?? 'Admin' : member?.name ?? 'Member',
    actorRole: ROLE_LABELS[session.role],
  }
}

type AuditLogInput = Omit<AuditLog, 'id' | 'timestamp' | 'actorId' | 'actorName' | 'actorRole'>

function createAuditLog(
  db: Database,
  event: AuditLogInput,
  session?: StoredSession | null,
): AuditLog {
  return {
    id: uid(),
    timestamp: new Date().toISOString(),
    ...auditActor(db, session === undefined ? loadSession() : session),
    ...event,
  }
}

function mergeAuditLogs(...lists: AuditLog[][]): AuditLog[] {
  const entries = new Map<string, AuditLog>()
  for (const list of lists) {
    for (const entry of list) entries.set(entry.id, entry)
  }
  return [...entries.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
}

function auditTarget<T extends { id: string }>(label: string, item: T): string {
  const named = item as T & {
    name?: unknown
    label?: unknown
    purpose?: unknown
    reference?: unknown
    memo?: unknown
  }
  const name = named.name ?? named.label ?? named.purpose ?? named.reference ?? named.memo
  return name ? `${label}: ${String(name)}` : `${label}: ${item.id}`
}

function auditDataChanges(
  before: Database,
  after: Database,
  session: StoredSession | null = loadSession(),
): AuditLog[] {
  const collections = [
    ['members', 'Member'],
    ['shares', 'Share transaction'],
    ['loans', 'Loan'],
    ['staff', 'Staff member'],
    ['accounts', 'Account'],
    ['journal', 'Journal entry'],
    ['recurring', 'Recurring template'],
    ['contacts', 'Contact'],
    ['interestRates', 'Interest rate'],
    ['obligations', 'Liability'],
    ['contributions', 'Contribution'],
    ['pendingPayments', 'Pending payment'],
  ] as const
  const events: AuditLog[] = []
  const create = (event: AuditLogInput) => createAuditLog(before, event, session)
  for (const [key, label] of collections) {
    const previous = before[key] as unknown as Array<{ id: string }>
    const current = after[key] as unknown as Array<{ id: string }>
    const previousById = new Map(previous.map((item) => [item.id, item]))
    const currentById = new Map(current.map((item) => [item.id, item]))
    for (const item of current) {
      const old = previousById.get(item.id)
      if (!old) {
        events.push(create({
          action: 'created',
          entity: label,
          entityId: item.id,
          target: auditTarget(label, item),
          details: `Created ${auditTarget(label, item)}`,
        }))
      } else if (JSON.stringify(old) !== JSON.stringify(item)) {
        events.push(create({
          action: 'updated',
          entity: label,
          entityId: item.id,
          target: auditTarget(label, item),
          details: `Updated ${auditTarget(label, item)}`,
        }))
      }
    }
    for (const item of previous) {
      if (!currentById.has(item.id)) {
        events.push(create({
          action: 'deleted',
          entity: label,
          entityId: item.id,
          target: auditTarget(label, item),
          details: `Deleted ${auditTarget(label, item)}`,
        }))
      }
    }
  }
  if (JSON.stringify(before.settings.general) !== JSON.stringify(after.settings.general)) {
    events.push(create({
      action: 'updated',
      entity: 'General settings',
      target: 'General settings',
      details: 'Updated general settings',
    }))
  }
  if (JSON.stringify(before.settings.microfinance) !== JSON.stringify(after.settings.microfinance)) {
    events.push(create({
      action: 'updated',
      entity: 'Microfinance settings',
      target: 'Microfinance settings',
      details: 'Updated microfinance settings',
    }))
  }
  if (JSON.stringify(before.admin) !== JSON.stringify(after.admin)) {
    events.push(create({
      action: 'updated',
      entity: 'Administrator account',
      target: 'Administrator account',
      details: 'Updated administrator account',
    }))
  }
  return events
}

function loadDb(accountId: string): Database {
  if (!accountId) return freshDb()
  try {
    const raw = localStorage.getItem(dbKey(accountId))
    if (!raw) return freshDb()
    return normalizeDb(JSON.parse(raw) as Partial<Database>)
  } catch {
    return freshDb()
  }
}

export interface Store {
  db: Database
  accountId: string // the group account currently loaded
  recordAuthEvent: (action: 'login' | 'logout', session: StoredSession) => void
  switchAccount: (accountId: string) => void // load another registered group's data
  addMember: (m: Omit<Member, 'id'>) => string // returns the new member id
  updateMember: (id: string, patch: Partial<Member>) => void
  deleteMember: (id: string) => string | null // returns error message or null
  addShares: (tx: Omit<ShareTransaction, 'id'>) => void
  updateShareTx: (id: string, patch: Partial<Omit<ShareTransaction, 'id'>>) => void // also re-syncs the posted SHR journal entry
  deleteShareTx: (id: string) => void // removes the record and its auto-posted SHR journal entry
  addLoan: (l: Omit<Loan, 'id' | 'repayments'>) => void
  respondGuarantor: (loanId: string, memberId: string, accept: boolean) => void
  respondSpecialLoan: (loanId: string, memberId: string, accept: boolean) => void
  addRepayment: (loanId: string, r: Omit<Repayment, 'id'>, depositAccountId?: string, attachment?: Attachment) => void
  updateLoan: (id: string, patch: Partial<Loan>) => void
  updateDisbursedLoan: (
    id: string,
    patch: {
      purpose?: string
      principal?: number
      monthlyRate?: number
      termMonths?: number
      disbursedAt?: string
    },
  ) => void // also re-syncs the posted DIS / INT journal entries
  deleteDisbursedLoan: (id: string) => void // removes the loan and all its journal entries
  approveLoan: (id: string) => void
  rejectLoan: (id: string) => void
  disburseLoan: (id: string, date: string, payAccountId?: string, description?: string) => void
  deleteLoan: (id: string) => void
  updateGeneralSettings: (patch: Partial<GeneralSettings>) => void
  updateMicroSettings: (patch: Partial<MicrofinanceSettings>) => void
  addInterestRate: (r: Omit<InterestRate, 'id' | 'createdAt'>) => void
  updateInterestRate: (id: string, patch: Partial<InterestRate>) => void
  deleteInterestRate: (id: string) => void
  addStaff: (s: Omit<StaffMember, 'id'>) => void
  updateStaff: (id: string, patch: Partial<StaffMember>) => void
  deleteStaff: (id: string) => void
  addAccount: (a: Omit<Account, 'id' | 'createdAt'>) => void
  updateAccount: (id: string, patch: Partial<Account>) => void
  deleteAccount: (id: string) => string | null // returns error message or null
  deleteAccounts: (ids: string[]) => { deleted: number; skipped: string[] }
  addJournalEntry: (e: Omit<JournalEntry, 'id' | 'createdAt'>) => void
  updateJournalEntry: (id: string, patch: Partial<JournalEntry>) => void
  deleteJournalEntry: (id: string) => void
  addRecurringTemplate: (t: Omit<RecurringTemplate, 'id' | 'createdAt'>) => void
  deleteRecurringTemplate: (id: string) => void
  addContact: (c: Omit<Contact, 'id' | 'createdAt'>) => void
  updateContact: (id: string, patch: Partial<Contact>) => void
  deleteContact: (id: string) => void
  addContribution: (c: Omit<CommunityContribution, 'id' | 'createdAt'>) => void
  updateContribution: (id: string, patch: Partial<CommunityContribution>) => void
  deleteContribution: (id: string) => void
  payObligation: (obligationId: string, amount: number, date: string, depositAccountId?: string, asLateFine?: boolean, attachment?: Attachment) => void
  addObligation: (o: Omit<Obligation, 'id' | 'createdAt' | 'paid'>) => void
  removeLiabilities: (
    selections: LiabilityRemovalSelection[],
    reason: string,
  ) => string | null
  editLiability: (
    id: string,
    patch: { label: string; amount: number; period: string },
    reason: string,
  ) => string | null
  addFinePayment: (memberId: string, amount: number, date: string, description: string, depositAccountId?: string) => void
  // payments recorded by normal members — they hit the books only after approval
  addPendingPayment: (p: Omit<PendingPayment, 'id' | 'createdAt'>) => void
  updatePendingPayment: (id: string, patch: Partial<Omit<PendingPayment, 'id' | 'createdBy' | 'createdAt'>>) => void
  deletePendingPayment: (id: string) => void // reject — the payment never reaches the books
  approvePendingPayment: (id: string) => string | null // post it to the ledger/loans/liabilities
  updateReceipt: (entryId: string, patch: { date?: string; amount?: number; memo?: string }) => void
  deleteReceipt: (entryId: string) => void
  replaceReceipt: (
    entryId: string,
    payment: {
      payType: 'loan' | 'saving' | 'latefine' | 'fine' | 'contribution' | 'other'
      memberId: string
      loanId?: string
      obligationId?: string
      amount: number
      date: string
      depositAccountId?: string
      attachment?: Attachment
    },
  ) => void // reverse the original payment and re-apply it with the edited values
  waiveLoanInterest: (id: string, date: string) => void // forgive the loan's remaining interest
  waiveLoanPenalty: (id: string) => void // forgive the loan's calculated late penalty
  declareBadDebt: (id: string, date: string) => void // write the loan off as a bad debt
  setupGroup: (
    admin: AdminAccount,
    general: Pick<GeneralSettings, 'orgName' | 'phone' | 'email' | 'foundedAt' | 'logo'>,
  ) => string // create a fresh account for a new group and its admin — returns the new account ID
  loadDefaultAccounts: () => void
  loadDemo: () => void
  resetAll: () => void
  refresh: () => Promise<void> // re-read data from local storage or cloud
  importDb: (raw: unknown) => boolean // restore from a backup file
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [accountId, setAccountId] = useState(
    () => loadSession()?.accountId ?? migrateLegacyDb() ?? loadRegistry()[0]?.id ?? '',
  )
  const [db, setDbState] = useState<Database>(() => loadDb(accountId))
  const setDb: Dispatch<SetStateAction<Database>> = useCallback(
    (action) => {
      const session = loadSession()
      setDbState((current) => {
        const next = typeof action === 'function' ? action(current) : action
        if (next === current) return current
        const normalized = { ...next, auditLogs: next.auditLogs ?? current.auditLogs ?? [] }
        if (normalized.auditLogs.length > current.auditLogs.length) return normalized
        const events = auditDataChanges(current, normalized, session)
        return events.length > 0
          ? { ...normalized, auditLogs: [...current.auditLogs, ...events] }
          : normalized
      })
    },
    [],
  )
  const [cloudReady, setCloudReady] = useState(() => {
    const session = loadSession()
    return !(
      session?.cloudToken &&
      isCloudOn() &&
      session.accountId === accountId
    )
  })

  useEffect(() => {
    if (!accountId || !cloudReady) return
    localStorage.setItem(dbKey(accountId), JSON.stringify(db))
    // multi-device mode: every change also goes to the cloud (debounced)
    const session = loadSession()
    if (session?.cloudToken && session.accountId === accountId && isCloudOn()) {
      cloudSaveDebounced(session.cloudToken, db)
    }
  }, [db, accountId, cloudReady])

  // multi-device mode: pull the latest shared data when the app starts
  useEffect(() => {
    const session = loadSession()
    if (!session?.cloudToken || !isCloudOn() || session.accountId !== accountId) return
    let active = true
    const initialDb = db
    cloudLoad(session.cloudToken)
      .then((r) => {
        if (active && r) {
          const loaded = normalizeDb(r.data)
          setDbState((current) =>
            current === initialDb
              ? { ...loaded, auditLogs: mergeAuditLogs(current.auditLogs, loaded.auditLogs) }
              : current,
          )
        }
      })
      .catch((error: unknown) => {
        console.error('Could not load cloud data; using the local copy.', error)
      })
      .finally(() => {
        if (active) setCloudReady(true)
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])

  useEffect(() => {
    let active = true
    let checkingToken: string | null = null

    const validateSession = async () => {
      const session = loadSession()
      const token = session?.cloudToken
      if (!token || !isCloudOn() || token === checkingToken) return

      checkingToken = token
      try {
        const valid = await cloudSessionValid(token)
        if (active && !valid && loadSession()?.cloudToken === token) {
          window.dispatchEvent(new Event(CLOUD_SESSION_REPLACED_EVENT))
        }
      } catch (error) {
        if (active) console.error('Could not verify the cloud session; will retry.', error)
      } finally {
        if (checkingToken === token) checkingToken = null
      }
    }

    void validateSession()
    const intervalId = window.setInterval(() => void validateSession(), 10000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [])

  // Post due recurring journal entries + generate mandatory monthly obligations.
  // Runs once per app start and again on every manual data refresh.
  const runEngines = useCallback(() => {
    setDb((d) => {
      if (d.recurring.length === 0) return d
      const today = todayISO()
      const generated: JournalEntry[] = []
      const templates = d.recurring.map((t) => {
        let next = t.nextDue
        let guard = 0
        while (
          next <= today &&
          (t.endType === 'none' || (t.endDate !== undefined && next <= t.endDate)) &&
          guard < 60
        ) {
          generated.push({
            id: uid(),
            date: next,
            reference: t.reference,
            memo: t.memo,
            source: 'recurring',
            createdAt: today,
            lines: t.lines.map((l) => ({ ...l, id: uid() })),
          })
          next = advanceDate(next, t.interval, t.every)
          guard++
        }
        return next === t.nextDue ? t : { ...t, nextDue: next }
      })
      if (generated.length === 0) return d
      return { ...d, journal: [...d.journal, ...generated], recurring: templates }
    })

    // Create mandatory obligations (monthly saving + monthly contributions) once per app start,
    // back-filling every month from the member's joining month (or the contribution's creation
    // month) up to the current month, so missed months are captured too.
    setDb((d) => {
      const today = todayISO()
      const currentPeriod = today.slice(0, 7) // YYYY-MM
      const labelOf = (period: string) =>
        new Date(`${period}-02`).toLocaleDateString('en-GB', {
          month: 'short',
          year: 'numeric',
        })
      // inclusive list of YYYY-MM periods from -> to
      const monthList = (from: string, to: string): string[] => {
        const out: string[] = []
        let [y, m] = from.split('-').map(Number)
        const [ty, tm] = to.split('-').map(Number)
        while (y < ty || (y === ty && m <= tm)) {
          out.push(`${y}-${String(m).padStart(2, '0')}`)
          m += 1
          if (m > 12) {
            m = 1
            y += 1
          }
        }
        return out
      }
      const active = d.members.filter((m) => m.active)
      if (active.length === 0) return d
      const seen = new Set(
        d.obligations.map(
          (o) => `${o.memberId}|${o.kind}|${o.period}|${o.itemId ?? ''}`,
        ),
      )
      for (const removal of d.liabilityRemovals) {
        if (removal.kind !== 'latefine') {
          seen.add(`${removal.memberId}|${removal.kind}|${removal.period}|${removal.itemId ?? ''}`)
        }
      }
      for (const event of d.auditLogs) {
        if (
          event.action === 'edited' &&
          event.entity === 'Liability' &&
          event.memberId &&
          event.obligationKind &&
          event.previousPeriod
        ) {
          seen.add(
            `${event.memberId}|${event.obligationKind}|${event.previousPeriod}|${event.itemId ?? ''}`,
          )
        }
      }
      const fresh: Obligation[] = []
      const minSaving = d.settings.microfinance.minSavingsAmount
      for (const m of active) {
        const periods = monthList(m.joinedAt.slice(0, 7), currentPeriod)
        for (const period of periods) {
          if (minSaving > 0) {
            const key = `${m.id}|saving|${period}|`
            if (!seen.has(key)) {
              seen.add(key)
              fresh.push({
                id: uid(),
                memberId: m.id,
                kind: 'saving',
                label: `Monthly saving — ${labelOf(period)}`,
                period,
                amount: minSaving,
                paid: 0,
                createdAt: today,
              })
            }
          }
          for (const c of d.contributions) {
            if (!c.active || !c.mandatory || c.frequency !== 'monthly' || c.amount <= 0) continue
            if (period < c.createdAt.slice(0, 7)) continue // not back-filled before the item existed
            const key = `${m.id}|contribution|${period}|${c.id}`
            if (!seen.has(key)) {
              seen.add(key)
              fresh.push({
                id: uid(),
                memberId: m.id,
                kind: 'contribution',
                itemId: c.id,
                label: `${c.name} — ${labelOf(period)}`,
                period,
                amount: c.amount,
                paid: 0,
                createdAt: today,
              })
            }
          }
        }
      }
      if (fresh.length === 0) return d
      return { ...d, obligations: [...d.obligations, ...fresh] }
    })
  }, [setDb])

  useEffect(() => {
    if (cloudReady) runEngines()
  }, [cloudReady, runEngines])

  const store = useMemo<Store>(() => ({
    db,
    accountId,
    recordAuthEvent: (action, session) => {
      const event = {
        action,
        entity: 'Session',
        entityId: session.memberId ?? 'admin',
        details: action === 'login' ? 'Successful login' : 'Logged out',
      } as const
      if (action === 'logout') {
        const log = createAuditLog(
          db,
          { ...event, target: auditActor(db, session).actorName },
          session,
        )
        const updated = { ...db, auditLogs: mergeAuditLogs(db.auditLogs, [log]) }
        setDbState((current) => ({
          ...current,
          auditLogs: mergeAuditLogs(current.auditLogs, [log]),
        }))
        if (accountId) localStorage.setItem(dbKey(accountId), JSON.stringify(updated))
        if (session.cloudToken && session.accountId === accountId && isCloudOn()) {
          cloudSaveDebounced(session.cloudToken, updated)
          void cloudFlushPendingSave().catch((error: unknown) => {
            console.error('Could not save the logout audit event to the cloud.', error)
          })
        }
        return
      }
      setDbState((current) => {
        const log = createAuditLog(
          current,
          { ...event, target: auditActor(current, session).actorName },
          session,
        )
        return { ...current, auditLogs: [...current.auditLogs, log] }
      })
    },

    switchAccount: (id) => {
      setAccountId(id)
      setDbState(loadDb(id))
    },

    addMember: (m) => {
      const id = uid()
      setDb((d) => ({ ...d, members: [...d.members, { ...m, id }] }))
      return id
    },

    updateMember: (id, patch) =>
      setDb((d) => ({
        ...d,
        members: d.members.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      })),

    deleteMember: (id) => {
      const hasShares = db.shares.some((s) => s.memberId === id)
      const hasLoans = db.loans.some((l) => l.memberId === id)
      if (hasShares || hasLoans) {
        return 'This member has share or loan records. Remove those records first.'
      }
      setDb((d) => ({ ...d, members: d.members.filter((m) => m.id !== id) }))
      return null
    },

    addShares: (tx) =>
      setDb((d) => {
        const id = uid()
        const total = tx.shares * tx.pricePerShare
        const member = d.members.find((m) => m.id === tx.memberId)
        const entry = autoEntry(d, {
          date: tx.date,
          prefix: 'SHR',
          memo: `Share purchase — ${member?.name ?? 'member'} (${tx.shares} shares)`,
          source: 'share',
          lines: [
            {
              account:
                d.accounts.find((a) => a.id === tx.depositAccountId) ??
                findAccount(d, 'Cash on Hand', 'Cash and cash equivalents'),
              debit: total,
              credit: 0,
            },
            { account: findAccount(d, 'Member Share Capital', "Owner's equity"), debit: 0, credit: total },
          ],
        })
        if (entry) {
          entry.refKind = 'share'
          entry.refId = id
        }
        return {
          ...d,
          shares: [...d.shares, { ...tx, id }],
          journal: entry ? [...d.journal, entry] : d.journal,
        }
      }),

    updateShareTx: (id, patch) =>
      setDb((d) => {
        const old = d.shares.find((s) => s.id === id)
        if (!old) return d
        const next: ShareTransaction = { ...old, ...patch }
        const total = next.shares * next.pricePerShare
        const memberName = (mid: string) => d.members.find((m) => m.id === mid)?.name ?? 'member'
        const deposit =
          d.accounts.find((a) => a.id === next.depositAccountId) ??
          findAccount(d, 'Cash on Hand', 'Cash and cash equivalents')
        const shareCapital = findAccount(d, 'Member Share Capital', "Owner's equity")
        const memo = `Share purchase — ${memberName(next.memberId)} (${next.shares} shares)`
        // locate the auto-posted SHR entry: entries created since this link carry refKind/refId,
        // older ones fall back to their original memo + date
        const legacyMemo = `Share purchase — ${memberName(old.memberId)} (${old.shares} shares)`
        const idx = d.journal.findIndex(
          (e) =>
            (e.refKind === 'share' && e.refId === id) ||
            (e.source === 'share' &&
              e.refId === undefined &&
              e.date === old.date &&
              e.memo === legacyMemo),
        )
        let journal = d.journal
        if (idx >= 0) {
          journal = journal.map((e, i) =>
            i === idx
              ? {
                  ...e,
                  date: next.date,
                  memo,
                  lines: e.lines.map((l) =>
                    l.debit > 0
                      ? { ...l, accountId: deposit?.id ?? l.accountId, debit: total, credit: 0 }
                      : { ...l, accountId: shareCapital?.id ?? l.accountId, debit: 0, credit: total },
                  ),
                }
              : e,
          )
        } else {
          // no auto entry existed — post one so the ledger matches the record
          const entry = autoEntry(d, {
            date: next.date,
            prefix: 'SHR',
            memo,
            source: 'share',
            lines: [
              { account: deposit, debit: total, credit: 0 },
              { account: shareCapital, debit: 0, credit: total },
            ],
          })
          if (entry) {
            entry.refKind = 'share'
            entry.refId = id
            journal = [...journal, entry]
          }
        }
        return {
          ...d,
          shares: d.shares.map((s) => (s.id === id ? next : s)),
          journal,
        }
      }),

    deleteShareTx: (id) =>
      setDb((d) => {
        const tx = d.shares.find((s) => s.id === id)
        if (!tx) return d
        const member = d.members.find((m) => m.id === tx.memberId)
        const memo = `Share purchase — ${member?.name ?? 'member'} (${tx.shares} shares)`
        // only fall back to the memo match when it points at exactly this transaction
        const identical =
          d.shares.filter(
            (s) => s.memberId === tx.memberId && s.shares === tx.shares && s.date === tx.date,
          ).length === 1
        const legacyMatches = d.journal.filter(
          (e) =>
            e.source === 'share' &&
            e.refId === undefined &&
            e.date === tx.date &&
            e.memo === memo,
        ).length
        const dropLegacy = identical && legacyMatches === 1
        return {
          ...d,
          shares: d.shares.filter((s) => s.id !== id),
          journal: d.journal.filter(
            (e) =>
              !(
                (e.refKind === 'share' && e.refId === id) ||
                (dropLegacy &&
                  e.source === 'share' &&
                  e.refId === undefined &&
                  e.date === tx.date &&
                  e.memo === memo)
              ),
          ),
        }
      }),

    addLoan: (l) =>
      setDb((d) => ({
        ...d,
        loans: [
          ...d.loans,
          {
            ...l,
            id: uid(),
            repayments: [],
            // every chosen guarantor must accept before the application reaches the approval queue
            guarantorConsent:
              (l.guarantorIds?.length ?? 0) > 0
                ? Object.fromEntries(l.guarantorIds!.map((g) => [g, 'pending' as const]))
                : undefined,
          },
        ],
      })),

    respondGuarantor: (loanId, memberId, accept) =>
      setDb((d) => ({
        ...d,
        loans: d.loans.map((l) => {
          if (l.id !== loanId || !l.guarantorConsent || !(memberId in l.guarantorConsent)) return l
          const guarantorConsent = {
            ...l.guarantorConsent,
            [memberId]: accept ? ('accepted' as const) : ('rejected' as const),
          }
          const updated = { ...l, guarantorConsent }
          return {
            // one rejection is enough to reject the whole application
            ...updated,
            approval: !accept
              ? 'rejected'
              : !d.settings.microfinance.loanApprovalLevels &&
                  specialLoanMembersAccepted(updated) &&
                  guarantorsDecided(updated)
                ? 'approved'
                : l.approval,
          }
        }),
      })),

    respondSpecialLoan: (loanId, memberId, accept) =>
      setDb((d) => ({
        ...d,
        loans: d.loans.map((l) => {
          if (
            l.id !== loanId ||
            !l.specialLoan ||
            l.approval !== 'pending' ||
            specialLoanMembersAccepted(l) ||
            specialLoanMembersRejected(l) ||
            !l.memberConsent ||
            l.memberConsent[memberId] !== 'pending'
          ) {
            return l
          }
          const updated = {
            ...l,
            memberConsent: {
              ...l.memberConsent,
              [memberId]: accept ? ('accepted' as const) : ('rejected' as const),
            },
          }
          if (specialLoanMembersRejected(updated)) {
            return { ...updated, approval: 'rejected' as const }
          }
          if (
            specialLoanMembersAccepted(updated) &&
            !d.settings.microfinance.loanApprovalLevels &&
            guarantorsDecided(updated)
          ) {
            return { ...updated, approval: 'approved' as const }
          }
          return updated
        }),
      })),

    updateLoan: (id, patch) =>
      setDb((d) => ({
        ...d,
        loans: d.loans.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      })),

    addRepayment: (loanId, r, depositAccountId, attachment) =>
      setDb((d) => applyRepayment(d, loanId, r, depositAccountId, attachment)),

    approveLoan: (id) =>
      setDb((d) => ({
        ...d,
        loans: d.loans.map((l) =>
          l.id === id &&
          l.approval === 'pending' &&
          specialLoanMembersAccepted(l) &&
          guarantorsDecided(l)
            ? { ...l, approval: 'approved' }
            : l,
        ),
      })),

    rejectLoan: (id) =>
      setDb((d) => ({
        ...d,
        loans: d.loans.map((l) => (l.id === id ? { ...l, approval: 'rejected' } : l)),
      })),

    disburseLoan: (id, date, payAccountId, description) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan) return d
        const member = d.members.find((m) => m.id === loan.memberId)
        const payout =
          d.accounts.find((a) => a.id === payAccountId) ??
          findAccount(d, 'Cash on Hand', 'Cash and cash equivalents')
        const memo = `Loan disbursed — ${member?.name ?? 'member'} (${loan.purpose || 'General loan'})${description ? ` · ${description}` : ''}`
        const entries: JournalEntry[] = []
        const disEntry = autoEntry(d, {
          date,
          prefix: 'DIS',
          memo,
          source: 'loan',
          lines: [
            { account: findAccount(d, 'Member Loans Receivable', 'Accounts receivable (A/R)'), debit: loan.principal, credit: 0 },
            { account: payout, debit: 0, credit: loan.principal },
          ],
        })
        if (disEntry) {
          disEntry.refKind = 'disbursement'
          disEntry.refId = id
          entries.push(disEntry)
        }
        // accrue the loan interest upfront: Interest Receivable (balance sheet) / Interest Income (income statement)
        const totalInterest = loan.principal * (loan.monthlyRate / 100) * loan.termMonths
        if (totalInterest > 0) {
          const intEntry = autoEntry(d, {
            date,
            prefix: 'INT',
            memo: `Interest accrued — ${member?.name ?? 'member'} (${loan.purpose || 'General loan'})`,
            source: 'loan',
            lines: [
              { account: findAccount(d, 'Accrued Interest', 'Current assets'), debit: totalInterest, credit: 0 },
              { account: findAccount(d, 'Loan Interest Income', 'Other income'), debit: 0, credit: totalInterest },
            ],
          })
          if (intEntry) {
            intEntry.refKind = 'interest-accrual'
            intEntry.refId = id
            entries.push(intEntry)
          }
        }
        return {
          ...d,
          loans: d.loans.map((l) => (l.id === id ? { ...l, disbursedAt: date } : l)),
          journal: [...d.journal, ...entries],
        }
      }),

    updateDisbursedLoan: (id, patch) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan) return d
        const updated = { ...loan, ...patch }
        const member = d.members.find((m) => m.id === updated.memberId)
        const totalInterest = updated.principal * (updated.monthlyRate / 100) * updated.termMonths
        // keep the posted disbursement / interest-accrual entries in sync
        const journal = d.journal.map((e) => {
          if (e.refKind === 'disbursement' && e.refId === id) {
            return {
              ...e,
              date: updated.disbursedAt ?? e.date,
              memo: `Loan disbursed — ${member?.name ?? 'member'} (${updated.purpose || 'General loan'})`,
              lines: e.lines.map((ln, i) =>
                i === 0 ? { ...ln, debit: updated.principal } : { ...ln, credit: updated.principal },
              ),
            }
          }
          if (e.refKind === 'interest-accrual' && e.refId === id) {
            return {
              ...e,
              date: updated.disbursedAt ?? e.date,
              memo: `Interest accrued — ${member?.name ?? 'member'} (${updated.purpose || 'General loan'})`,
              lines: e.lines.map((ln, i) =>
                i === 0 ? { ...ln, debit: totalInterest } : { ...ln, credit: totalInterest },
              ),
            }
          }
          return e
        })
        return { ...d, loans: d.loans.map((l) => (l.id === id ? updated : l)), journal }
      }),

    deleteDisbursedLoan: (id) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan) return d
        const repaymentIds = new Set(loan.repayments.map((r) => r.id))
        const linkedOblIds = new Set(d.obligations.filter((o) => o.loanId === id).map((o) => o.id))
        return {
          ...d,
          loans: d.loans.filter((l) => l.id !== id),
          obligations: d.obligations.filter((o) => o.loanId !== id),
          journal: d.journal.filter(
            (e) =>
              !(
                (e.refKind === 'disbursement' || e.refKind === 'interest-accrual') &&
                e.refId === id
              ) &&
              !(e.refKind === 'repayment' && e.refId !== undefined && repaymentIds.has(e.refId)) &&
              !(e.refKind === 'obligation' && e.refId !== undefined && linkedOblIds.has(e.refId)),
          ),
        }
      }),

    deleteLoan: (id) =>
      setDb((d) => ({ ...d, loans: d.loans.filter((l) => l.id !== id) })),

    updateGeneralSettings: (patch) => {
      // keep the account registry name in sync with the group name
      if (patch.orgName && accountId) renameAccount(accountId, patch.orgName)
      setDb((d) => ({
        ...d,
        settings: { ...d.settings, general: { ...d.settings.general, ...patch } },
      }))
    },

    updateMicroSettings: (patch) =>
      setDb((d) => ({
        ...d,
        settings: { ...d.settings, microfinance: { ...d.settings.microfinance, ...patch } },
      })),

    addInterestRate: (r) =>
      setDb((d) => ({
        ...d,
        interestRates: [...d.interestRates, { ...r, id: uid(), createdAt: todayISO() }],
      })),

    updateInterestRate: (id, patch) =>
      setDb((d) => ({
        ...d,
        interestRates: d.interestRates.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      })),

    deleteInterestRate: (id) =>
      setDb((d) => ({ ...d, interestRates: d.interestRates.filter((r) => r.id !== id) })),

    addStaff: (s) =>
      setDb((d) => ({ ...d, staff: [...d.staff, { ...s, id: uid() }] })),

    updateStaff: (id, patch) =>
      setDb((d) => ({
        ...d,
        staff: d.staff.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      })),

    deleteStaff: (id) =>
      setDb((d) => ({ ...d, staff: d.staff.filter((s) => s.id !== id) })),

    addAccount: (a) =>
      setDb((d) => ({
        ...d,
        accounts: [...d.accounts, { ...a, id: uid(), createdAt: todayISO() }],
      })),

    updateAccount: (id, patch) =>
      setDb((d) => ({
        ...d,
        accounts: d.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      })),

    deleteAccount: (id) => {
      const used = db.journal.some((e) => e.lines.some((l) => l.accountId === id))
      if (used) {
        return 'This account has transactions and cannot be deleted.'
      }
      const hasChildren = db.accounts.some((a) => a.parentId === id)
      if (hasChildren) {
        return 'This account has sub-accounts. Delete or move them first.'
      }
      setDb((d) => ({ ...d, accounts: d.accounts.filter((a) => a.id !== id) }))
      return null
    },

    deleteAccounts: (ids) => {
      const skipped: string[] = []
      const removable = new Set<string>()
      for (const id of ids) {
        const account = db.accounts.find((a) => a.id === id)
        if (!account) continue
        const used = db.journal.some((e) => e.lines.some((l) => l.accountId === id))
        const hasChildren = db.accounts.some((a) => a.parentId === id)
        if (used || hasChildren) skipped.push(account.name)
        else removable.add(id)
      }
      if (removable.size > 0) {
        setDb((d) => ({ ...d, accounts: d.accounts.filter((a) => !removable.has(a.id)) }))
      }
      return { deleted: removable.size, skipped }
    },

    addJournalEntry: (e) =>
      setDb((d) => ({
        ...d,
        journal: [...d.journal, { ...e, id: uid(), createdAt: todayISO() }],
      })),

    updateJournalEntry: (id, patch) =>
      setDb((d) => ({
        ...d,
        journal: d.journal.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      })),

    deleteJournalEntry: (id) =>
      setDb((d) => ({ ...d, journal: d.journal.filter((e) => e.id !== id) })),

    addRecurringTemplate: (t) =>
      setDb((d) => ({
        ...d,
        recurring: [...d.recurring, { ...t, id: uid(), createdAt: todayISO() }],
      })),

    deleteRecurringTemplate: (id) =>
      setDb((d) => ({ ...d, recurring: d.recurring.filter((t) => t.id !== id) })),

    addContact: (c) =>
      setDb((d) => ({
        ...d,
        contacts: [...d.contacts, { ...c, id: uid(), createdAt: todayISO() }],
      })),

    updateContact: (id, patch) =>
      setDb((d) => ({
        ...d,
        contacts: d.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      })),

    deleteContact: (id) =>
      setDb((d) => ({ ...d, contacts: d.contacts.filter((c) => c.id !== id) })),

    addContribution: (c) =>
      setDb((d) => {
        const item: CommunityContribution = { ...c, id: uid(), createdAt: todayISO() }
        // a mandatory one-off item becomes a liability for every active member immediately
        const newObligations: Obligation[] =
          item.mandatory && item.frequency === 'once' && item.amount > 0
            ? d.members
                .filter((m) => m.active)
                .map((m) => ({
                  id: uid(),
                  memberId: m.id,
                  kind: 'contribution' as const,
                  itemId: item.id,
                  label: item.name,
                  period: todayISO().slice(0, 7),
                  amount: item.amount,
                  paid: 0,
                  createdAt: todayISO(),
                }))
            : []
        return {
          ...d,
          contributions: [...d.contributions, item],
          obligations: [...d.obligations, ...newObligations],
        }
      }),

    updateContribution: (id, patch) =>
      setDb((d) => ({
        ...d,
        contributions: d.contributions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      })),

    deleteContribution: (id) =>
      setDb((d) => ({
        ...d,
        contributions: d.contributions.filter((c) => c.id !== id),
        // keep obligations already paid; drop unpaid ones for this item
        obligations: d.obligations.filter((o) => o.itemId !== id || o.paid > 0),
      })),

    payObligation: (obligationId, amount, date, depositAccountId, asLateFine, attachment) =>
      setDb((d) => applyObligationPayment(d, obligationId, amount, date, depositAccountId, undefined, asLateFine, attachment)),

    addObligation: (o) =>
      setDb((d) => ({
        ...d,
        obligations: [...d.obligations, { ...o, id: uid(), paid: 0, createdAt: todayISO() }],
      })),

    removeLiabilities: (selections, reason) => {
      const cleanReason = reason.trim()
      if (!cleanReason) return 'Enter a reason for removing the selected liability.'
      if (selections.length === 0) return 'Choose at least one liability to remove.'

      const uniqueSelections = Array.from(
        new Map(
          selections.map((selection) => [
            `${selection.type}:${selection.obligationId}`,
            selection,
          ]),
        ).values(),
      )
      const today = todayISO()
      for (const selection of uniqueSelections) {
        const obligation = db.obligations.find((o) => o.id === selection.obligationId)
        if (!obligation) return 'A selected liability no longer exists. Refresh and try again.'
        if (selection.type === 'latefine') {
          if (
            obligation.kind !== 'saving' ||
            obligationPenalty(obligation, db.settings.microfinance, today) <= 0
          ) {
            return 'A selected late fine is no longer due. Refresh and try again.'
          }
        } else if (obligation.paid > 0 || (obligation.penaltyPaid ?? 0) > 0) {
          return 'Paid liabilities cannot be removed.'
        }
      }

      const session = loadSession()
      setDb((d) => {
        const removalKeys = new Set(
          uniqueSelections.map((selection) => `${selection.type}:${selection.obligationId}`),
        )
        const removed: LiabilityRemoval[] = []
        const deletedIds = new Set<string>()
        const waivedFines = new Map<string, number>()

        const addRemoval = (
          obligation: Obligation,
          kind: LiabilityRemoval['kind'],
          amount: number,
          label = obligation.label,
        ) => {
          removed.push({
            id: uid(),
            obligationId: obligation.id,
            memberId: obligation.memberId,
            memberName: d.members.find((m) => m.id === obligation.memberId)?.name ?? 'Unknown',
            kind,
            label,
            period: obligation.period,
            itemId: obligation.itemId,
            amount,
            reason: cleanReason,
            removedAt: today,
          })
        }

        for (const selection of uniqueSelections) {
          const obligation = d.obligations.find((o) => o.id === selection.obligationId)
          if (!obligation) continue
          if (selection.type === 'latefine') {
            const amount = obligationPenalty(obligation, d.settings.microfinance, today)
            addRemoval(obligation, 'latefine', amount, `${obligation.label} — Late fine`)
            waivedFines.set(
              obligation.id,
              (waivedFines.get(obligation.id) ?? 0) + amount,
            )
            continue
          }

          addRemoval(
            obligation,
            obligation.kind,
            Math.max(0, obligation.amount - obligation.paid),
          )
          deletedIds.add(obligation.id)
          const lateFine = obligationPenalty(obligation, d.settings.microfinance, today)
          if (
            lateFine > 0 &&
            !removalKeys.has(`latefine:${obligation.id}`)
          ) {
            addRemoval(obligation, 'latefine', lateFine, `${obligation.label} — Late fine`)
          }
        }

        const auditEvents = removed.map((item) => {
          const obligation = d.obligations.find((o) => o.id === item.obligationId)
          return createAuditLog(
            d,
            {
              action: 'removed',
              entity: 'Liability',
              entityId: item.obligationId,
              target: `${item.kind === 'latefine' ? 'Late fine' : item.kind} — ${item.label}`,
              details: `Removed ${item.label} (${fmtMoney(item.amount)})`,
              reason: cleanReason,
              amount: item.amount,
              sourceId: item.id,
              memberId: item.memberId,
              obligationKind: obligation?.kind,
              itemId: item.itemId,
            },
            session,
          )
        })

        return {
          ...d,
          obligations: d.obligations
            .filter((o) => !deletedIds.has(o.id))
            .map((o) => {
              const removedPenalty = waivedFines.get(o.id)
              return removedPenalty
                ? { ...o, penaltyRemoved: (o.penaltyRemoved ?? 0) + removedPenalty }
                : o
            }),
          liabilityRemovals: [...d.liabilityRemovals, ...removed],
          auditLogs: [...d.auditLogs, ...auditEvents],
        }
      })
      return null
    },

    editLiability: (id, patch, reason) => {
      const cleanReason = reason.trim()
      const cleanLabel = patch.label.trim()
      if (!cleanReason) return 'Enter a reason for editing the liability.'
      if (cleanReason.length > 500) return 'The reason cannot exceed 500 characters.'
      if (!cleanLabel) return 'Enter a liability description.'
      if (!Number.isFinite(patch.amount) || patch.amount <= 0) {
        return 'Enter an amount greater than zero.'
      }
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(patch.period)) {
        return 'Choose a valid liability period.'
      }
      const obligation = db.obligations.find((item) => item.id === id)
      if (!obligation) return 'This liability no longer exists. Refresh and try again.'
      if (obligation.loanId) return 'Edit loan-linked liabilities from the loan record.'
      if (obligation.paid > 0 || (obligation.penaltyPaid ?? 0) > 0) {
        return 'Only unpaid liabilities can be edited.'
      }
      const needsUniquePeriod = obligation.kind === 'saving' || obligation.kind === 'contribution'
      if (
        needsUniquePeriod &&
        db.obligations.some(
          (item) =>
            item.id !== id &&
            item.memberId === obligation.memberId &&
            item.kind === obligation.kind &&
            item.period === patch.period &&
            item.itemId === obligation.itemId,
        )
      ) {
        return 'Another liability of this type already exists for that member and period.'
      }
      if (
        cleanLabel === obligation.label &&
        patch.amount === obligation.amount &&
        patch.period === obligation.period
      ) {
        return 'No liability changes were made.'
      }

      const before = `Description: ${obligation.label}; Amount: ${fmtMoney(obligation.amount)}; Period: ${obligation.period}`
      const after = `Description: ${cleanLabel}; Amount: ${fmtMoney(patch.amount)}; Period: ${patch.period}`
      const session = loadSession()
      setDb((d) => {
        const current = d.obligations.find((item) => item.id === id)
        if (
          !current ||
          current.paid > 0 ||
          (current.penaltyPaid ?? 0) > 0 ||
          current.loanId ||
          ((current.kind === 'saving' || current.kind === 'contribution') &&
            d.obligations.some(
              (item) =>
                item.id !== id &&
                item.memberId === current.memberId &&
                item.kind === current.kind &&
                item.period === patch.period &&
                item.itemId === current.itemId,
            ))
        ) {
          return d
        }
        const auditEvent = createAuditLog(
          d,
          {
            action: 'edited',
            entity: 'Liability',
            entityId: id,
            target: `Liability — ${current.label}`,
            details: 'Edited unpaid liability',
            reason: cleanReason,
            memberId: current.memberId,
            obligationKind: current.kind,
            itemId: current.itemId,
            previousPeriod: current.period,
            before,
            after,
          },
          session,
        )
        return {
          ...d,
          obligations: d.obligations.map((item) =>
            item.id === id
              ? { ...item, label: cleanLabel, amount: patch.amount, period: patch.period }
              : item,
          ),
          auditLogs: [...d.auditLogs, auditEvent],
        }
      })
      return null
    },

    addFinePayment: (memberId, amount, date, description, depositAccountId) =>
      setDb((d) => applyFinePayment(d, memberId, amount, date, description, depositAccountId)),

    addPendingPayment: (p) =>
      setDb((d) => ({
        ...d,
        pendingPayments: [...d.pendingPayments, { ...p, id: uid(), createdAt: todayISO() }],
      })),

    updatePendingPayment: (id, patch) =>
      setDb((d) => ({
        ...d,
        pendingPayments: d.pendingPayments.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      })),

    deletePendingPayment: (id) =>
      setDb((d) => ({ ...d, pendingPayments: d.pendingPayments.filter((p) => p.id !== id) })),

    approvePendingPayment: (id) => {
      const pendingPayment = db.pendingPayments.find((x) => x.id === id)
      if (!pendingPayment) return 'Pending payment not found.'
      if (pendingPayment.payType === 'latefine') {
        const obligation = db.obligations.find((o) => o.id === pendingPayment.obligationId)
        const due = obligation
          ? obligationPenalty(obligation, db.settings.microfinance, pendingPayment.date)
          : 0
        if (pendingPayment.amount > due) {
          return `Only ${fmtMoney(due)} remains due for this late fine. Edit or reject this payment.`
        }
      }
      setDb((d) => {
        const p = d.pendingPayments.find((x) => x.id === id)
        if (!p) return d
        let state: Database = { ...d, pendingPayments: d.pendingPayments.filter((x) => x.id !== id) }
        if (p.payType === 'loan' && p.loanId) {
          state = applyRepayment(state, p.loanId, { date: p.date, amount: p.amount }, p.depositAccountId, p.attachment)
        } else if (p.obligationId) {
          state = applyObligationPayment(
            state,
            p.obligationId,
            p.amount,
            p.date,
            p.depositAccountId,
            undefined,
            p.payType === 'latefine',
            p.attachment,
          )
        }
        return state
      })
      return null
    },

    updateReceipt: (entryId, patch) =>
      setDb((d) => {
        const entry = d.journal.find((e) => e.id === entryId)
        if (!entry) return d
        const oldAmount = entry.lines.reduce((s, l) => s + l.debit, 0)
        const amount = patch.amount ?? oldAmount
        const scale = oldAmount > 0 ? amount / oldAmount : 1
        let creditSum = 0
        const lines = entry.lines.map((l, i) => {
          const nl = { ...l }
          if (nl.debit > 0) nl.debit = amount
          if (nl.credit > 0) {
            nl.credit = Math.round(nl.credit * scale)
            creditSum += nl.credit
          }
          void i
          return nl
        })
        // fix rounding drift on the last credit line so debits still equal credits
        const drift = amount - creditSum
        if (drift !== 0) {
          for (let i = lines.length - 1; i >= 0; i--) {
            if (lines[i].credit > 0) {
              lines[i].credit += drift
              break
            }
          }
        }
        let loans = d.loans
        let obligations = d.obligations
        if (entry.refKind === 'repayment' && entry.refId) {
          loans = d.loans.map((l) => ({
            ...l,
            repayments: l.repayments.map((r) =>
              r.id === entry.refId
                ? { ...r, amount, date: patch.date ?? r.date }
                : r,
            ),
          }))
        } else if (entry.refKind === 'obligation' && entry.refId) {
          const delta = amount - oldAmount
          obligations = d.obligations.map((o) =>
            o.id === entry.refId
              ? {
                  ...o,
                  paid: entry.lateFine ? o.paid : Math.max(0, o.paid + delta),
                  penaltyPaid: entry.lateFine
                    ? Math.max(0, (o.penaltyPaid ?? 0) + delta)
                    : o.penaltyPaid,
                }
              : o,
          )
        }
        return {
          ...d,
          loans,
          obligations,
          journal: d.journal.map((e) =>
            e.id === entryId
              ? { ...e, date: patch.date ?? e.date, memo: patch.memo ?? e.memo, lines }
              : e,
          ),
        }
      }),

    deleteReceipt: (entryId) => setDb((d) => reverseReceiptGroup(d, entryId)),

    replaceReceipt: (entryId, payment) =>
      setDb((d) => {
        let state = reverseReceiptGroup(d, entryId)
        if (payment.payType === 'loan' && payment.loanId) {
          state = applyRepayment(
            state,
            payment.loanId,
            { date: payment.date, amount: payment.amount },
            payment.depositAccountId,
            payment.attachment,
          )
        } else if (payment.obligationId) {
          state = applyObligationPayment(
            state,
            payment.obligationId,
            payment.amount,
            payment.date,
            payment.depositAccountId,
            undefined,
            payment.payType === 'latefine',
            payment.attachment,
          )
        }
        return state
      }),

    waiveLoanInterest: (id, date) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan || loan.badDebtAt) return d
        const due = loanInterestDue(loan)
        if (due <= 0) return d
        const member = d.members.find((m) => m.id === loan.memberId)
        // reverse the interest that was accrued at disbursement
        const entry = autoEntry(d, {
          date,
          prefix: 'JV',
          memo: `Interest waived — ${member?.name ?? 'member'} (${loan.purpose || 'General loan'})`,
          source: 'loan',
          lines: [
            { account: findAccount(d, 'Loan Interest Income', 'Other income'), debit: due, credit: 0 },
            { account: findAccount(d, 'Accrued Interest', 'Current assets'), debit: 0, credit: due },
          ],
        })
        return {
          ...d,
          loans: d.loans.map((l) =>
            l.id === id ? { ...l, waivedInterest: (l.waivedInterest ?? 0) + due } : l,
          ),
          journal: entry ? [...d.journal, entry] : d.journal,
        }
      }),

    waiveLoanPenalty: (id) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan || loan.badDebtAt) return d
        const p = loanLatePenalty(loan, d.obligations, d.settings.microfinance, todayISO())
        if (p <= 0) return d
        return {
          ...d,
          loans: d.loans.map((l) =>
            l.id === id ? { ...l, waivedPenalty: (l.waivedPenalty ?? 0) + p } : l,
          ),
        }
      }),

    declareBadDebt: (id, date) =>
      setDb((d) => {
        const loan = d.loans.find((l) => l.id === id)
        if (!loan || loan.badDebtAt) return d
        const outstanding = loanOutstanding(loan, d.obligations)
        if (outstanding <= 0) return d
        const member = d.members.find((m) => m.id === loan.memberId)
        const interestPart = loanInterestDue(loan)
        const principalPart = Math.max(0, outstanding - interestPart)
        const res = ensureAccount(d.accounts, { name: 'Bad Debts', type: 'Other expense' })
        const lines = [
          { account: res.account, debit: outstanding, credit: 0 },
          ...(principalPart > 0
            ? [{ account: findAccount(d, 'Member Loans Receivable', 'Accounts receivable (A/R)'), debit: 0, credit: principalPart }]
            : []),
          ...(interestPart > 0
            ? [{ account: findAccount(d, 'Accrued Interest', 'Current assets'), debit: 0, credit: interestPart }]
            : []),
        ].filter((l) => l.debit > 0 || l.credit > 0)
        const entry = autoEntry(d, {
          date,
          prefix: 'JV',
          memo: `Bad debt written off — ${member?.name ?? 'member'} (${loan.purpose || 'General loan'})`,
          source: 'loan',
          lines,
        })
        if (entry) {
          entry.refKind = 'bad-debt'
          entry.refId = id
          entry.groupId = uid()
        }
        return {
          ...d,
          accounts: res.accounts,
          loans: d.loans.map((l) => (l.id === id ? { ...l, badDebtAt: date } : l)),
          // linked liabilities are uncollectible too — close them with the write-off
          obligations: d.obligations.map((o) =>
            o.loanId === id ? { ...o, paid: o.amount } : o,
          ),
          journal: entry ? [...d.journal, entry] : d.journal,
        }
      }),

    loadDefaultAccounts: () =>
      setDb((d) => ({
        ...d,
        accounts: [...d.accounts, ...defaultAccounts()],
      })),

    loadDemo: () => {
      const t = todayISO()
      const m1 = uid(), m2 = uid(), m3 = uid(), m4 = uid()
      const l1 = uid(), l2 = uid()
      const acc = DEFAULT_ACCOUNTS.map((a) => ({
        ...a,
        id: uid(),
        parentId: null,
        createdAt: '2026-01-12',
      }))
      const byName = (n: string) => acc.find((a) => a.name === n)!.id
      const cashId = byName('Cash on Hand')
      const shareCapId = byName('Member Share Capital')
      const rentId = byName('Office Rent')
      const loansRecId = byName('Member Loans Receivable')
      const r1 = uid(), r2 = uid(), r3 = uid(), r4 = uid()
      const pmtEntry = (repId: string, ref: string, date: string, memberName: string, amount: number): JournalEntry => ({
        id: uid(), date, reference: ref,
        memo: `Loan repayment — ${memberName}`,
        source: 'loan', createdAt: date, refKind: 'repayment', refId: repId,
        lines: [
          { id: uid(), accountId: cashId, debit: amount, credit: 0 },
          { id: uid(), accountId: loansRecId, debit: 0, credit: amount },
        ],
      })
      setDb({
        members: [
          { id: m1, name: 'Amina Juma', phone: '+255 712 345 678', nationalId: '19850101-12345', joinedAt: '2026-01-12', active: true, role: 'member' },
          { id: m2, name: 'Baraka Mushi', phone: '+255 754 222 111', nationalId: '19900315-67890', joinedAt: '2026-01-12', active: true, role: 'member' },
          { id: m3, name: 'Neema Charles', phone: '+255 689 555 333', nationalId: '19950720-11223', joinedAt: '2026-02-03', active: true, role: 'member' },
          { id: m4, name: 'Joseph Kimaro', phone: '+255 765 888 999', nationalId: '19881130-44556', joinedAt: '2026-03-15', active: false, role: 'member' },
        ],
        shares: [
          { id: uid(), memberId: m1, date: '2026-01-12', shares: 10, pricePerShare: 10000 },
          { id: uid(), memberId: m1, date: '2026-04-05', shares: 5, pricePerShare: 10000 },
          { id: uid(), memberId: m2, date: '2026-01-12', shares: 20, pricePerShare: 10000 },
          { id: uid(), memberId: m3, date: '2026-02-03', shares: 8, pricePerShare: 10000 },
          { id: uid(), memberId: m4, date: '2026-03-15', shares: 4, pricePerShare: 10000 },
        ],
        loans: [
          {
            id: l1, memberId: m1, principal: 500000, monthlyRate: 5, termMonths: 6,
            issuedAt: '2026-06-01', purpose: 'Business stock', approval: 'approved',
            disbursedAt: '2026-06-01',
            repayments: [
              { id: r1, date: '2026-07-02', amount: 100000 },
              { id: r2, date: '2026-08-30', amount: 100000 },
              { id: r3, date: t, amount: 50000 },
            ],
          },
          {
            id: l2, memberId: m2, principal: 1000000, monthlyRate: 4, termMonths: 12,
            issuedAt: '2026-09-10', purpose: 'Boda boda purchase', approval: 'approved',
            disbursedAt: '2026-09-10',
            repayments: [{ id: r4, date: '2026-10-10', amount: 120000 }],
          },
        ],
        staff: [
          { id: uid(), name: 'Daudi Mwakalinga', role: 'Manager', phone: '+255 713 000 111', email: 'daudi@kikundi.co.tz', salary: 800000, hiredAt: '2025-12-01', active: true },
          { id: uid(), name: 'Zawadi Peter', role: 'Loan Officer', phone: '+255 767 444 555', email: 'zawadi@kikundi.co.tz', salary: 450000, hiredAt: '2026-01-05', active: true },
          { id: uid(), name: 'Emmanuel Sospeter', role: 'Accountant', phone: '+255 719 777 222', email: 'emmanuel@kikundi.co.tz', salary: 500000, hiredAt: '2026-01-05', active: true },
        ],
        accounts: acc,
        recurring: [],
        contacts: [
          { id: uid(), kind: 'supplier', name: 'TANESCO', phone: '+255 222 111 000', email: '', address: 'Dar es Salaam', createdAt: t },
          { id: uid(), kind: 'supplier', name: 'City Office Supplies', phone: '+255 713 999 888', email: '', address: 'Dar es Salaam', createdAt: t },
          { id: uid(), kind: 'customer', name: 'Azam Traders', phone: '+255 754 333 222', email: '', address: 'Dar es Salaam', createdAt: t },
        ],
        settings: {
          general: DEFAULT_GENERAL_SETTINGS,
          microfinance: DEFAULT_MICRO_SETTINGS,
        },
        obligations: [],
        contributions: [],
        pendingPayments: [],
        liabilityRemovals: [],
        auditLogs: db.auditLogs,
        interestRates: [
          { id: uid(), name: 'Standard loan', rate: 5, minAmount: 0, maxAmount: 0, active: true, createdAt: t },
        ],
        journal: [
          {
            id: uid(), date: '2026-01-12', reference: 'JV-001',
            memo: 'Member share capital contributions',
            source: 'manual', createdAt: '2026-01-12',
            lines: [
              { id: uid(), accountId: cashId, debit: 470000, credit: 0 },
              { id: uid(), accountId: shareCapId, debit: 0, credit: 470000 },
            ],
          },
          {
            id: uid(), date: '2026-10-05', reference: 'EXP-001',
            memo: 'Office rent — November',
            source: 'expense', createdAt: '2026-10-05',
            lines: [
              { id: uid(), accountId: rentId, debit: 150000, credit: 0 },
              { id: uid(), accountId: cashId, debit: 0, credit: 150000 },
            ],
          },
          pmtEntry(r1, 'PMT-001', '2026-07-02', 'Amina Juma', 100000),
          pmtEntry(r2, 'PMT-002', '2026-08-30', 'Amina Juma', 100000),
          pmtEntry(r3, 'PMT-003', t, 'Amina Juma', 50000),
          pmtEntry(r4, 'PMT-004', '2026-10-10', 'Baraka Mushi', 120000),
        ],
      })
    },

    // a new group starts with a clean database; the admin and group identity are stored
    setupGroup: (admin, general) => {
      const id = newAccountId()
      registerAccount({ id, name: general.orgName, createdAt: todayISO() })
      setAccountId(id)
      setDbState({
        ...freshDb(),
        settings: {
          general: { ...DEFAULT_GENERAL_SETTINGS, ...general },
          microfinance: DEFAULT_MICRO_SETTINGS,
        },
        admin,
      })
      return id
    },

    resetAll: () =>
      // keep the admin account and group identity so nobody is locked out
      setDb((d) => ({
        ...freshDb(),
        auditLogs: d.auditLogs,
        settings: { general: d.settings.general, microfinance: DEFAULT_MICRO_SETTINGS },
        admin: d.admin,
      })),

    refresh: async () => {
      const currentDb = db
      const session = loadSession()
      if (session?.cloudToken && isCloudOn() && session.accountId === accountId) {
        await cloudFlushPendingSave()
        const r = await cloudLoad(session.cloudToken)
        if (!r) throw new Error('Could not load data from cloud — sign in again and retry.')
        const loaded = normalizeDb(r.data)
        setDbState((current) =>
          current === currentDb
            ? { ...loaded, auditLogs: mergeAuditLogs(current.auditLogs, loaded.auditLogs) }
            : current,
        )
      } else {
        if (accountId) localStorage.setItem(dbKey(accountId), JSON.stringify(currentDb))
        setDbState((current) => (current === currentDb ? loadDb(accountId) : current))
      }
      runEngines()
    },

    importDb: (raw) => {
      try {
        // accept both a plain database and the backup wrapper format
        const obj = raw as { app?: string; data?: Partial<Database> }
        const candidate = obj && typeof obj === 'object' && obj.data ? obj.data : (obj as Partial<Database>)
        if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.accounts)) {
          return false
        }
        const imported = normalizeDb(candidate)
        const importEvent = createAuditLog(db, {
          action: 'updated',
          entity: 'Database backup',
          target: 'Database backup',
          details: 'Imported a database backup',
        })
        setDb({
          ...imported,
          auditLogs: mergeAuditLogs(db.auditLogs, imported.auditLogs, [importEvent]),
        })
        return true
      } catch {
        return false
      }
    },
  }), [db, accountId, runEngines, setDb])

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
