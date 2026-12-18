import type { Account, JournalEntry } from '@/types'
import { isCreditNormal, topGroupOf, TYPE_GROUPS } from '@/lib/accounting'

/** A report line: label, amount, and display hints. */
export interface ReportRow {
  key: string
  label: string
  amount: number | null // null = label-only row
  depth: number // 0 = top-level, 1 = sub-account
  kind: 'account' | 'section' | 'total' | 'grand' | 'note'
}

export interface ReportSection {
  key: string
  title: string
  rows: ReportRow[]
  total: number
  totalLabel: string
}

export const GROUP_ORDER = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const

export type ReportBasis = 'accrual' | 'cash'

/**
 * Cash basis = only entries that touch a cash/bank account count.
 * Whole entries are kept (both legs), so the books stay balanced either way.
 */
function filterByBasis(
  journal: JournalEntry[],
  accounts: Account[],
  basis: ReportBasis,
): JournalEntry[] {
  if (basis === 'accrual') return journal
  const cashIds = new Set(
    accounts.filter((a) => a.type === 'Cash and cash equivalents').map((a) => a.id),
  )
  return journal.filter((e) => e.lines.some((l) => cashIds.has(l.accountId)))
}

/* ------------------------------------------------------------------ */
/* core math                                                           */
/* ------------------------------------------------------------------ */

interface LineFilter {
  from?: string // ISO date, inclusive
  to?: string // ISO date, inclusive
}

function linesFor(journal: JournalEntry[], f: LineFilter) {
  const out: { accountId: string; debit: number; credit: number }[] = []
  for (const e of journal) {
    if (f.from && e.date < f.from) continue
    if (f.to && e.date > f.to) continue
    for (const l of e.lines) out.push(l)
  }
  return out
}

/** Signed activity of one account in a period, on its normal side (positive = normal balance). */
export function accountActivity(account: Account, journal: JournalEntry[], f: LineFilter): number {
  let dr = 0
  let cr = 0
  for (const l of linesFor(journal, f)) {
    if (l.accountId === account.id) {
      dr += l.debit
      cr += l.credit
    }
  }
  return isCreditNormal(account.type) ? cr - dr : dr - cr
}

/** Balance of one account as of a date (no date = all time), on its normal side. */
export function accountBalanceAsOf(account: Account, journal: JournalEntry[], asOf?: string): number {
  const opening = account.openingBalance ?? 0 // legacy
  return opening + accountActivity(account, journal, { to: asOf })
}

function childrenOf(id: string, accounts: Account[]): Account[] {
  return accounts.filter((a) => a.parentId === id)
}

/** Balance including sub-accounts. */
export function rolledBalanceAsOf(a: Account, accounts: Account[], journal: JournalEntry[], asOf?: string): number {
  let t = accountBalanceAsOf(a, journal, asOf)
  for (const c of childrenOf(a.id, accounts)) t += accountBalanceAsOf(c, journal, asOf)
  return t
}

/** Period activity including sub-accounts. */
export function rolledActivity(a: Account, accounts: Account[], journal: JournalEntry[], f: LineFilter): number {
  let t = accountActivity(a, journal, f)
  for (const c of childrenOf(a.id, accounts)) t += accountActivity(c, journal, f)
  return t
}

function sortAccounts(list: Account[]): Account[] {
  const typeOrder = new Map<string, number>()
  let i = 0
  for (const g of GROUP_ORDER) {
    for (const t of Object.keys(TYPE_GROUPS[g] ?? {})) typeOrder.set(t, i++)
  }
  return [...list].sort(
    (a, b) =>
      (typeOrder.get(a.type) ?? 99) - (typeOrder.get(b.type) ?? 99) ||
      a.name.localeCompare(b.name),
  )
}

/** Top-level accounts (and orphans) sorted in financial-statement order. */
export function statementAccounts(accounts: Account[]): Account[] {
  const ids = new Set(accounts.map((a) => a.id))
  return sortAccounts(
    accounts.filter((a) => !a.parentId || !ids.has(a.parentId)),
  )
}

/* ------------------------------------------------------------------ */
/* trial balance                                                       */
/* ------------------------------------------------------------------ */

export interface TrialBalanceRow {
  account: Account
  depth: number
  debit: number
  credit: number
}

export function trialBalance(
  accounts: Account[],
  journalIn: JournalEntry[],
  asOf?: string,
  basis: ReportBasis = 'accrual',
): { rows: TrialBalanceRow[]; totalDebit: number; totalCredit: number } {
  const journal = filterByBasis(journalIn, accounts, basis)
  const rows: TrialBalanceRow[] = []
  let totalDebit = 0
  let totalCredit = 0
  for (const p of statementAccounts(accounts)) {
    const push = (a: Account, depth: number) => {
      const bal = accountBalanceAsOf(a, journal, asOf)
      const debit = bal > 0 && !isCreditNormal(a.type) ? bal : bal < 0 && isCreditNormal(a.type) ? -bal : 0
      const credit = bal > 0 && isCreditNormal(a.type) ? bal : bal < 0 && !isCreditNormal(a.type) ? -bal : 0
      // accounts with no balance are left out of the report
      if (Math.abs(bal) < 0.005) return
      rows.push({ account: a, depth, debit, credit })
      totalDebit += debit
      totalCredit += credit
    }
    push(p, 0)
    for (const c of sortAccounts(childrenOf(p.id, accounts))) push(c, 1)
  }
  return { rows, totalDebit, totalCredit }
}

/* ------------------------------------------------------------------ */
/* income statement (period)                                           */
/* ------------------------------------------------------------------ */

export function incomeStatement(
  accounts: Account[],
  journalIn: JournalEntry[],
  from?: string,
  to?: string,
  basis: ReportBasis = 'accrual',
) {
  const journal = filterByBasis(journalIn, accounts, basis)
  const f: LineFilter = { from, to }
  const mk = (title: string, types: string[]): ReportSection => {
    const rows: ReportRow[] = []
    let total = 0
    for (const t of types) {
      const ofType = statementAccounts(accounts).filter((a) => a.type === t)
      for (const p of ofType) {
        const kids = sortAccounts(childrenOf(p.id, accounts)).map((c) => ({
          account: c,
          amount: accountActivity(c, journal, f),
        }))
        const own = accountActivity(p, journal, f)
        const rolled = kids.reduce((s, k) => s + k.amount, own)
        // skip accounts (and sub-accounts) with no activity in the period
        const keptKids = kids.filter((k) => Math.abs(k.amount) >= 0.005)
        if (Math.abs(own) < 0.005 && keptKids.length === 0) continue
        rows.push({ key: p.id, label: p.name, amount: rolled, depth: 0, kind: 'account' })
        for (const k of keptKids) {
          rows.push({
            key: k.account.id,
            label: k.account.name,
            amount: k.amount,
            depth: 1,
            kind: 'account',
          })
        }
        total += rolled
      }
    }
    return { key: title, title, rows, total, totalLabel: `Total ${title}` }
  }

  const income = mk('Income', ['Income'])
  const cogs = mk('Cost of sales', ['Cost of sales'])
  const expenses = mk('Expenses', ['Expenses'])
  const otherIncome = mk('Other income', ['Other income'])
  const otherExpense = mk('Other expense', ['Other expense'])

  const grossProfit = income.total - cogs.total
  const netIncome = grossProfit - expenses.total + otherIncome.total - otherExpense.total
  return { income, cogs, expenses, otherIncome, otherExpense, grossProfit, netIncome }
}

/* ------------------------------------------------------------------ */
/* balance sheet (as of)                                               */
/* ------------------------------------------------------------------ */

export function balanceSheet(
  accounts: Account[],
  journalIn: JournalEntry[],
  asOf?: string,
  basis: ReportBasis = 'accrual',
) {
  const journal = filterByBasis(journalIn, accounts, basis)
  const mk = (title: string, types: string[]): ReportSection => {
    const rows: ReportRow[] = []
    let total = 0
    for (const t of types) {
      const ofType = statementAccounts(accounts).filter((a) => a.type === t)
      for (const p of ofType) {
        const kids = sortAccounts(childrenOf(p.id, accounts)).map((c) => ({
          account: c,
          amount: accountBalanceAsOf(c, journal, asOf),
        }))
        const own = accountBalanceAsOf(p, journal, asOf)
        const rolled = kids.reduce((s, k) => s + k.amount, own)
        // skip accounts (and sub-accounts) with no balance
        const keptKids = kids.filter((k) => Math.abs(k.amount) >= 0.005)
        if (Math.abs(own) < 0.005 && keptKids.length === 0) continue
        rows.push({ key: p.id, label: p.name, amount: rolled, depth: 0, kind: 'account' })
        for (const k of keptKids) {
          rows.push({
            key: k.account.id,
            label: k.account.name,
            amount: k.amount,
            depth: 1,
            kind: 'account',
          })
        }
        total += rolled
      }
    }
    return { key: title, title, rows, total, totalLabel: `Total ${title}` }
  }

  const assets = mk('Assets', Object.keys(TYPE_GROUPS.ASSET))
  const liabilities = mk('Liabilities', Object.keys(TYPE_GROUPS.LIABILITY))
  const equity = mk('Equity', Object.keys(TYPE_GROUPS.EQUITY))

  // current earnings = all income/expense activity up to the as-of date
  const ni = incomeStatement(accounts, journal, undefined, asOf, basis).netIncome
  equity.rows.push({ key: 'net-income', label: 'Net income', amount: ni, depth: 0, kind: 'account' })
  equity.total += ni

  return { assets, liabilities, equity, totalLiabEquity: liabilities.total + equity.total }
}

/* ------------------------------------------------------------------ */
/* general ledger (period, per account)                                */
/* ------------------------------------------------------------------ */

export interface LedgerLine {
  date: string
  reference: string
  memo: string
  debit: number
  credit: number
  balance: number // running, on the account's normal side
}

export interface LedgerAccountBlock {
  account: Account
  opening: number
  lines: LedgerLine[]
  closing: number
  totalDebit: number
  totalCredit: number
}

export function generalLedger(
  accounts: Account[],
  journalIn: JournalEntry[],
  from?: string,
  to?: string,
  accountId: string = 'all',
  basis: ReportBasis = 'accrual',
): LedgerAccountBlock[] {
  const journal = filterByBasis(journalIn, accounts, basis)
  const targets = sortAccounts(
    accounts.filter((a) => accountId === 'all' || a.id === accountId),
  )
  const blocks: LedgerAccountBlock[] = []
  for (const a of targets) {
    const opening = from ? accountActivity(a, journal, { to: prevDay(from) }) : 0
    const lines: LedgerLine[] = []
    let bal = opening
    let totalDebit = 0
    let totalCredit = 0
    const entries = journal
      .filter((e) => (!from || e.date >= from) && (!to || e.date <= to))
      .sort((x, y) => x.date.localeCompare(y.date) || x.reference.localeCompare(y.reference))
    for (const e of entries) {
      for (const l of e.lines) {
        if (l.accountId !== a.id) continue
        bal += isCreditNormal(a.type) ? l.credit - l.debit : l.debit - l.credit
        totalDebit += l.debit
        totalCredit += l.credit
        lines.push({ date: e.date, reference: e.reference, memo: e.memo, debit: l.debit, credit: l.credit, balance: bal })
      }
    }
    if (lines.length === 0 && Math.abs(opening) < 0.005) continue
    blocks.push({ account: a, opening, lines, closing: bal, totalDebit, totalCredit })
  }
  return blocks
}

function prevDay(iso: string): string {
  // local time — toISOString() would shift the day (UTC)
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d - 1)
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${dt.getFullYear()}-${mm}-${dd}`
}

/* ------------------------------------------------------------------ */
/* statement of cash flows (indirect, period)                          */
/* ------------------------------------------------------------------ */

export interface CashFlowLine {
  key: string
  label: string
  amount: number
}

export interface CashFlowSection {
  key: string
  title: string
  lines: CashFlowLine[]
  total: number
}

export function cashFlow(
  accounts: Account[],
  journalIn: JournalEntry[],
  from?: string,
  to?: string,
  basis: ReportBasis = 'accrual',
) {
  const journal = filterByBasis(journalIn, accounts, basis)
  const f: LineFilter = { from, to }
  const ni = incomeStatement(accounts, journal, from, to, basis).netIncome

  const top = statementAccounts(accounts)
  const change = (types: string[], sign: 1 | -1): CashFlowLine[] => {
    const out: CashFlowLine[] = []
    for (const a of top) {
      if (!types.includes(a.type)) continue
      const delta = rolledActivity(a, accounts, journal, f)
      if (Math.abs(delta) < 0.005) continue
      out.push({ key: a.id, label: `${delta > 0 ? 'Increase' : 'Decrease'} in ${a.name}`, amount: sign * delta })
    }
    return out
  }

  const operating: CashFlowSection = {
    key: 'operating',
    title: 'Operating activities',
    lines: [
      { key: 'ni', label: 'Net income', amount: ni },
      ...change(['Accounts receivable (A/R)', 'Current assets'], -1),
      ...change(['Accounts payable (A/P)', 'Credit card', 'Current liabilities'], 1),
    ],
    total: 0,
  }
  operating.total = operating.lines.reduce((s, l) => s + l.amount, 0)

  const investing: CashFlowSection = {
    key: 'investing',
    title: 'Investing activities',
    lines: change(['Fixed assets', 'Non-current assets'], -1).map((l) => ({
      ...l,
      label: l.label.replace('Increase', 'Purchase of').replace('Decrease', 'Sale of'),
    })),
    total: 0,
  }
  investing.total = investing.lines.reduce((s, l) => s + l.amount, 0)

  const financing: CashFlowSection = {
    key: 'financing',
    title: 'Financing activities',
    lines: change(['Non-current liabilities', "Owner's equity"], 1).map((l) => ({
      ...l,
      label: l.label.replace('Increase in', 'Proceeds from').replace('Decrease in', 'Repayment of'),
    })),
    total: 0,
  }
  financing.total = financing.lines.reduce((s, l) => s + l.amount, 0)

  const netChange = operating.total + investing.total + financing.total
  const cashTypes = ['Cash and cash equivalents']
  const cashAt = (asOf?: string) =>
    top
      .filter((a) => cashTypes.includes(a.type))
      .reduce((s, a) => s + rolledBalanceAsOf(a, accounts, journal, asOf), 0)

  const beginning = from ? cashAt(prevDay(from)) : 0
  const ending = beginning + netChange
  return { operating, investing, financing, netChange, beginning, ending }
}

export { topGroupOf }
