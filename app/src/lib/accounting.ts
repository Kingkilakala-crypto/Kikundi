import type { Account, AccountType, JournalEntry } from '@/types'

/**
 * QuickBooks-style chart of accounts structure:
 * 5 top-level groups → account types → detail types.
 */
export const TYPE_GROUPS: Record<string, Record<string, string[]>> = {
  ASSET: {
    'Cash and cash equivalents': [
      'Bank', 'Cash and cash equivalents', 'Cash on hand', 'Client trust account',
      'Money Market', 'Rents Held in Trust', 'Savings',
    ],
    'Accounts receivable (A/R)': ['Accounts Receivable (A/R)'],
    'Current assets': [
      'Allowance for Bad Debts', 'Assets available for sale', 'Development Costs',
      'Employee Cash Advances', 'Inventory', 'Investment – Mortgage/Real Estate Loans',
      'Investment – Tax-Exempt Securities', 'Investment – U.S. Government Obligations',
      'Investments – Other', 'Loans To Officers', 'Loans to Others', 'Loans to Stockholders',
      'Other Current Assets', 'Prepaid Expenses', 'Retainage', 'Undeposited Funds',
    ],
    'Fixed assets': [
      'Accumulated Amortization', 'Accumulated Depletion', 'Accumulated Depreciation',
      'Buildings', 'Depletable Assets', 'Fixed Asset Computers', 'Fixed Asset Copiers',
      'Fixed Asset Furniture', 'Fixed Asset Other Tools Equipment', 'Fixed Asset Phone',
      'Fixed Asset Photo Video', 'Fixed Asset Software', 'Furniture & Fixtures',
      'Intangible Assets', 'Land', 'Leasehold Improvements', 'Machinery & Equipment',
      'Other fixed assets', 'Vehicles',
    ],
    'Non-current assets': [
      'Accumulated Amortization of Other Assets', 'Goodwill', 'Lease Buyout', 'Licenses',
      'Organizational Costs', 'Other Long-term Assets', 'Security Deposits',
    ],
  },
  LIABILITY: {
    'Credit card': ['Credit Card'],
    'Accounts payable (A/P)': ['Accounts Payable (A/P)'],
    'Current liabilities': [
      'Federal Income Tax Payable', 'Insurance Payable', 'Line of Credit', 'Loan Payable',
      'Other Current Liabilities', 'Payroll Clearing', 'Payroll Tax Payable',
      'Prepaid Expenses Payable', 'Rents in trust – Liability', 'Sales Tax Payable',
      'State/Local Income Tax Payable', 'Trust Accounts – Liabilities',
    ],
    'Non-current liabilities': ['Notes Payable', 'Other Long Term Liabilities', 'Shareholder Notes Payable'],
  },
  EQUITY: {
    "Owner's equity": [
      'Accumulated Adjustment', 'Common Stock', 'Dividends Paid', 'Opening Balance Equity',
      "Owner's Equity", "Owner's Investment", "Owner's Draw", 'Paid-In Capital or Surplus',
      "Partner's Equity", "Partner's Contributions", "Partner's Distributions",
      'Preferred Stock', 'Retained Earnings', 'Treasury Stock',
    ],
  },
  INCOME: {
    Income: [
      'Discounts/Refunds Given', 'Non-Profit Income', 'Other Primary Income', 'Sales',
      'Sales of Product Income', 'Service/Fee Income', 'Unapplied Cash Payment Income',
    ],
    'Other income': [
      'Dividend Income', 'Interest Earned', 'Other Investment Income',
      'Other Miscellaneous Income', 'Tax-Exempt Interest',
    ],
  },
  EXPENSE: {
    'Cost of sales': [
      'Cost of labor – COS', 'Equipment Rental – COS', 'Other Costs of Services – COS',
      'Shipping, Freight & Delivery – COS', 'Supplies & Materials – COGS',
    ],
    Expenses: [
      'Advertising/Promotional', 'Auto', 'Bad Debts', 'Bank Charges', 'Charitable Contributions',
      'Commissions & Fees', 'Contractors', 'Cost of Labor', 'Dues & Subscriptions',
      'Entertainment', 'Entertainment Meals', 'Equipment Rental', 'Finance costs', 'Insurance',
      'Interest Paid', 'Job Supplies', 'Legal & Professional Fees', 'Meals & Entertainment',
      'Office/General Administrative Expenses', 'Office Supplies & Software',
      'Other Business Expenses', 'Other Miscellaneous Service Cost', 'Payroll Expenses',
      'Promotional Meals', 'Reimbursable Expenses', 'Rent & Lease', 'Rent or Lease of Buildings',
      'Repair & Maintenance', 'Shipping, Freight & Delivery', 'Supplies & Materials',
      'Taxes & Licenses', 'Taxes Paid', 'Travel', 'Travel Meals', 'Utilities',
    ],
    'Other expense': ['Amortization', 'Depreciation', 'Other Miscellaneous Expense', 'Penalties & Settlements'],
  },
}

export const TOP_GROUPS = Object.keys(TYPE_GROUPS)

export const ACCOUNT_TYPES: AccountType[] = Object.values(TYPE_GROUPS).flatMap((types) =>
  Object.keys(types),
) as AccountType[]

export function detailsForType(type: string): string[] {
  for (const types of Object.values(TYPE_GROUPS)) {
    if (type in types) return types[type]
  }
  return []
}

export function topGroupOf(type: string): string {
  for (const [group, types] of Object.entries(TYPE_GROUPS)) {
    if (type in types) return group
  }
  return 'Assets'
}

// Types whose balance grows on the CREDIT side (all others grow on the DEBIT side)
const CREDIT_NORMAL: ReadonlySet<string> = new Set([
  'Accounts payable (A/P)',
  'Credit card',
  'Current liabilities',
  'Non-current liabilities',
  "Owner's equity",
  'Income',
  'Other income',
])

export function isCreditNormal(type: string): boolean {
  return CREDIT_NORMAL.has(type)
}

/** Map legacy account types (v1 and v2) to the current type names. */
export const LEGACY_TYPE_MAP: Record<string, string> = {
  // v1 names
  'Account Payable': 'Accounts payable (A/P)',
  'Account Receivable': 'Accounts receivable (A/R)',
  'Cost of Good Sold': 'Cost of sales',
  'Current Asset': 'Current assets',
  'Fixed Asset': 'Fixed assets',
  Liability: 'Non-current liabilities',
  // v2 names
  Bank: 'Cash and cash equivalents',
  'Accounts Receivable (A/R)': 'Accounts receivable (A/R)',
  'Other Current Assets': 'Current assets',
  'Fixed Assets': 'Fixed assets',
  'Other Assets': 'Non-current assets',
  'Credit Card': 'Credit card',
  'Accounts Payable (A/P)': 'Accounts payable (A/P)',
  'Other Current Liabilities': 'Current liabilities',
  'Long-Term Liabilities': 'Non-current liabilities',
  Equity: "Owner's equity",
  'Other Income': 'Other income',
  'Cost of Goods Sold (COGS)': 'Cost of sales',
  'Other Expense': 'Other expense',
}

/** Current balance of an account, respecting its normal (debit/credit) side. */
export function accountBalance(account: Account, journal: JournalEntry[]): number {
  let debits = 0
  let credits = 0
  for (const entry of journal) {
    for (const line of entry.lines) {
      if (line.accountId === account.id) {
        debits += line.debit
        credits += line.credit
      }
    }
  }
  const opening = account.openingBalance ?? 0 // legacy field
  return isCreditNormal(account.type)
    ? opening + credits - debits
    : opening + debits - credits
}

/** Balance of an account including all of its sub-accounts. */
export function accountBalanceWithChildren(
  account: Account,
  accounts: Account[],
  journal: JournalEntry[],
): number {
  let total = accountBalance(account, journal)
  for (const child of accounts) {
    if (child.parentId === account.id) total += accountBalance(child, journal)
  }
  return total
}

export function accountHasTransactions(accountId: string, journal: JournalEntry[]): boolean {
  return journal.some((entry) => entry.lines.some((line) => line.accountId === accountId))
}

export function accountHasChildren(accountId: string, accounts: Account[]): boolean {
  return accounts.some((a) => a.parentId === accountId)
}

export function entryTotal(entry: JournalEntry): number {
  return entry.lines.reduce((sum, l) => sum + l.debit, 0)
}

export function entryIsBalanced(entry: JournalEntry): boolean {
  const d = entry.lines.reduce((s, l) => s + l.debit, 0)
  const c = entry.lines.reduce((s, l) => s + l.credit, 0)
  return Math.abs(d - c) < 0.005
}

type DefaultAccount = Omit<Account, 'id' | 'createdAt' | 'parentId'>

/** QuickBooks Online default accounts, savings-group essentials, plus the
 *  permanent chart from kilakala.csv (deduplicated, classified per IFRS). */
export const DEFAULT_ACCOUNTS: DefaultAccount[] = [
  // ASSET
  { name: 'Cash on Hand', type: 'Cash and cash equivalents', detailType: 'Cash on hand', group: 'General', active: true },
  { name: 'Bank Account', type: 'Cash and cash equivalents', detailType: 'Bank', group: 'General', active: true },
  { name: 'Undeposited Funds', type: 'Current assets', detailType: 'Undeposited Funds', group: 'General', active: true },
  { name: 'Uncategorized Asset', type: 'Current assets', detailType: 'Other Current Assets', group: 'General', active: true },
  { name: 'Member Loans Receivable', type: 'Accounts receivable (A/R)', detailType: 'Accounts Receivable (A/R)', group: 'General', active: true },
  // LIABILITY
  { name: 'Accounts Payable', type: 'Accounts payable (A/P)', detailType: 'Accounts Payable (A/P)', group: 'General', active: true },
  // EQUITY
  { name: 'Opening Balance Equity', type: "Owner's equity", detailType: 'Opening Balance Equity', group: 'Financing', active: true },
  { name: 'Retained Earnings', type: "Owner's equity", detailType: 'Retained Earnings', group: 'Financing', active: true },
  { name: 'Member Share Capital', type: "Owner's equity", detailType: "Owner's Investment", group: 'Financing', active: true },
  // INCOME
  { name: 'Sales', type: 'Income', detailType: 'Sales', group: 'Operating', active: true },
  { name: 'Uncategorized Income', type: 'Income', detailType: 'Other Primary Income', group: 'Operating', active: true },
  { name: 'Loan Interest Income', type: 'Other income', detailType: 'Interest Earned', group: 'Operating', active: true },
  { name: 'Other Income', type: 'Income', detailType: 'Other Primary Income', group: 'Operating', active: true },
  // EXPENSE
  { name: 'Cost of Goods Sold', type: 'Cost of sales', detailType: 'Supplies & Materials – COGS', group: 'Operating', active: true },
  { name: 'Uncategorized Expense', type: 'Expenses', detailType: 'Other Business Expenses', group: 'Operating', active: true },
  { name: 'Ask My Accountant', type: 'Expenses', detailType: 'Other Business Expenses', group: 'Operating', active: true },
  { name: 'Salaries Expense', type: 'Expenses', detailType: 'Payroll Expenses', group: 'Operating', active: true },
  { name: 'Office Rent', type: 'Expenses', detailType: 'Rent or Lease of Buildings', group: 'Operating', active: true },
  { name: 'Office Supplies', type: 'Expenses', detailType: 'Supplies & Materials', group: 'Operating', active: true },
  { name: 'Transport Expense', type: 'Expenses', detailType: 'Travel', group: 'Operating', active: true },
  { name: 'Loan Loss Provision', type: 'Expenses', detailType: 'Bad Debts', group: 'Operating', active: true },
  { name: 'Office Equipment', type: 'Fixed assets', detailType: 'Machinery & Equipment', group: 'Investing', active: true },
  // ASSET
  { name: 'Accounts Receivable (A/R)', type: 'Accounts receivable (A/R)', detailType: 'Accounts Receivable (A/R)', group: 'Operating', active: true },
  { name: 'Cash', type: 'Cash and cash equivalents', detailType: 'Cash on hand', group: 'General', active: true },
  { name: 'Cash and cash equivalents', type: 'Cash and cash equivalents', detailType: 'Cash and cash equivalents', group: 'Operating', active: true },
  { name: 'Accrued Interest', type: 'Current assets', detailType: 'Other Current Assets', group: 'Operating', active: true },
  { name: 'Allowance for bad debt', type: 'Current assets', detailType: 'Allowance for Bad Debts', group: 'Operating', active: true },
  { name: 'Available for sale assets (short-term)', type: 'Current assets', detailType: 'Assets available for sale', group: 'Operating', active: true },
  { name: 'Inventory', type: 'Current assets', detailType: 'Inventory', group: 'Operating', active: true },
  { name: 'Loan Provision', type: 'Current assets', detailType: 'Allowance for Bad Debts', group: 'Operating', active: true },
  { name: 'Loan Restructure', type: 'Current assets', detailType: 'Loans to Others', group: 'Operating', active: true },
  { name: 'Loans and Advances to Customers', type: 'Current assets', detailType: 'Loans to Others', group: 'Operating', active: true },
  { name: 'Prepaid expenses', type: 'Current assets', detailType: 'Prepaid Expenses', group: 'Operating', active: true },
  { name: 'Uncategorised Asset', type: 'Current assets', detailType: 'Other Current Assets', group: 'Operating', active: true },
  { name: 'Withholding Tax Receivable', type: 'Current assets', detailType: 'Other Current Assets', group: 'Income Taxes', active: true },
  { name: 'Accumulated depreciation on property, plant and equipment', type: 'Fixed assets', detailType: 'Accumulated Depreciation', group: 'Investing', active: true },
  { name: 'Intangibles', type: 'Fixed assets', detailType: 'Intangible Assets', group: 'Investing', active: true },
  { name: 'Property, plant and equipment', type: 'Fixed assets', detailType: 'Land', group: 'Investing', active: true },
  { name: 'Assets held for sale', type: 'Non-current assets', detailType: 'Other Long-term Assets', group: 'Investing', active: true },
  { name: 'Deferred tax assets', type: 'Non-current assets', detailType: 'Other Long-term Assets', group: 'Income Taxes', active: true },
  { name: 'Goodwill', type: 'Non-current assets', detailType: 'Goodwill', group: 'Investing', active: true },
  { name: 'Long-Term Investments', type: 'Non-current assets', detailType: 'Other Long-term Assets', group: 'Investing', active: true },
  // LIABILITY
  { name: 'Supplier Credits', type: 'Accounts payable (A/P)', detailType: 'Accounts Payable (A/P)', group: 'Operating', active: true },
  { name: 'Accrued liabilities', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Customer Credits', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Customer Deposits', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Deferred Income', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Deferred Revenue', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Dividends payable', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Financing', active: true },
  { name: 'Income tax payable', type: 'Current liabilities', detailType: 'Federal Income Tax Payable', group: 'Income Taxes', active: true },
  { name: 'Member Savings', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Net Pay', type: 'Current liabilities', detailType: 'Payroll Clearing', group: 'Operating', active: true },
  { name: 'PAYE', type: 'Current liabilities', detailType: 'Payroll Tax Payable', group: 'Income Taxes', active: true },
  { name: 'Payroll Clearing', type: 'Current liabilities', detailType: 'Payroll Clearing', group: 'Operating', active: true },
  { name: 'Payroll liabilities', type: 'Current liabilities', detailType: 'Payroll Tax Payable', group: 'Operating', active: true },
  { name: 'Provision for Dividend', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Financing', active: true },
  { name: 'Sales Tax Payable', type: 'Current liabilities', detailType: 'Sales Tax Payable', group: 'Income Taxes', active: true },
  { name: 'Settlement', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Short term Liability', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Financing', active: true },
  { name: 'Short-term debit', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'Tax Payable', type: 'Current liabilities', detailType: 'Federal Income Tax Payable', group: 'Income Taxes', active: true },
  { name: 'Upfront Interest', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Operating', active: true },
  { name: 'VAT 18 Payable', type: 'Current liabilities', detailType: 'Sales Tax Payable', group: 'Income Taxes', active: true },
  { name: 'VAT 18 Suspense', type: 'Current liabilities', detailType: 'Sales Tax Payable', group: 'Income Taxes', active: true },
  { name: 'VAT Payable', type: 'Current liabilities', detailType: 'Sales Tax Payable', group: 'Income Taxes', active: true },
  { name: 'VAT Suspense', type: 'Current liabilities', detailType: 'Sales Tax Payable', group: 'Income Taxes', active: true },
  { name: 'Withholding Tax Payable', type: 'Current liabilities', detailType: 'Other Current Liabilities', group: 'Income Taxes', active: true },
  { name: 'Accrued holiday payable', type: 'Non-current liabilities', detailType: 'Other Long Term Liabilities', group: 'Operating', active: true },
  { name: 'Accrued non-current liabilities', type: 'Non-current liabilities', detailType: 'Other Long Term Liabilities', group: 'Financing', active: true },
  { name: 'Liabilities related to assets held for sale', type: 'Non-current liabilities', detailType: 'Other Long Term Liabilities', group: 'Financing', active: true },
  { name: 'Long term Liability', type: 'Non-current liabilities', detailType: 'Other Long Term Liabilities', group: 'Financing', active: true },
  { name: 'Long-term debt', type: 'Non-current liabilities', detailType: 'Notes Payable', group: 'Financing', active: true },
  // EQUITY
  { name: 'Dividend disbursed', type: 'Owner\'s equity', detailType: 'Dividends Paid', group: 'Financing', active: true },
  { name: 'Equity in earnings of subsidiaries', type: 'Owner\'s equity', detailType: 'Owner\'s Equity', group: 'Financing', active: true },
  { name: 'Other comprehensive income', type: 'Owner\'s equity', detailType: 'Accumulated Adjustment', group: 'Financing', active: true },
  { name: 'Owner Draws', type: 'Owner\'s equity', detailType: 'Owner\'s Draw', group: 'Financing', active: true },
  { name: 'Owner Equity', type: 'Owner\'s equity', detailType: 'Owner\'s Equity', group: 'Financing', active: true },
  { name: 'Share capital', type: 'Owner\'s equity', detailType: 'Common Stock', group: 'Financing', active: true },
  // INCOME
  { name: 'Application Fees', type: 'Income', detailType: 'Service/Fee Income', group: 'Operating', active: true },
  { name: 'Billable Expense Income', type: 'Income', detailType: 'Service/Fee Income', group: 'Operating', active: true },
  { name: 'Customer Refund', type: 'Income', detailType: 'Discounts/Refunds Given', group: 'Operating', active: true },
  { name: 'Insurance Fees', type: 'Income', detailType: 'Service/Fee Income', group: 'Operating', active: true },
  { name: 'Revenue', type: 'Income', detailType: 'Sales', group: 'Operating', active: true },
  { name: 'Revenue - General', type: 'Income', detailType: 'Sales', group: 'Operating', active: true },
  { name: 'Sales - retail', type: 'Income', detailType: 'Sales', group: 'Operating', active: true },
  { name: 'Sales - wholesale', type: 'Income', detailType: 'Sales', group: 'Operating', active: true },
  { name: 'Sales of Product Income', type: 'Income', detailType: 'Sales of Product Income', group: 'Operating', active: true },
  { name: 'Services', type: 'Income', detailType: 'Service/Fee Income', group: 'Operating', active: true },
  { name: 'Unapplied Cash Payment Income', type: 'Income', detailType: 'Unapplied Cash Payment Income', group: 'Operating', active: true },
  { name: 'Uncategorised Income', type: 'Income', detailType: 'Service/Fee Income', group: 'Operating', active: true },
  { name: 'Discount Received', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Dividend income', type: 'Other income', detailType: 'Dividend Income', group: 'Operating', active: true },
  { name: 'Exchange Gain or Loss', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Gain on Disposal of Fixed Asset', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Investing', active: true },
  { name: 'Interest', type: 'Other income', detailType: 'Interest Earned', group: 'Operating', active: true },
  { name: 'Interest income', type: 'Other income', detailType: 'Interest Earned', group: 'Operating', active: true },
  { name: 'Loans Recovered', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Loss on disposal of assets', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Other operating income (expenses)', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Penalty', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  { name: 'Unrealised loss on securities, net of tax', type: 'Other income', detailType: 'Other Miscellaneous Income', group: 'Operating', active: true },
  // EXPENSE
  { name: 'Cost of sales', type: 'Cost of sales', detailType: 'Supplies & Materials – COGS', group: 'Operating', active: true },
  { name: 'Freight and delivery - COS', type: 'Cost of sales', detailType: 'Shipping, Freight & Delivery – COS', group: 'Operating', active: true },
  { name: 'Bad debts', type: 'Expenses', detailType: 'Bad Debts', group: 'Operating', active: true },
  { name: 'Bank charges', type: 'Expenses', detailType: 'Bank Charges', group: 'Operating', active: true },
  { name: 'Commissions and fees', type: 'Expenses', detailType: 'Commissions & Fees', group: 'Operating', active: true },
  { name: 'Discount Allowed', type: 'Expenses', detailType: 'Other Business Expenses', group: 'Operating', active: true },
  { name: 'Dues and subscriptions', type: 'Expenses', detailType: 'Dues & Subscriptions', group: 'Operating', active: true },
  { name: 'Electricity', type: 'Expenses', detailType: 'Utilities', group: 'Operating', active: true },
  { name: 'Equipment rental', type: 'Expenses', detailType: 'Equipment Rental', group: 'Operating', active: true },
  { name: 'Gas', type: 'Expenses', detailType: 'Utilities', group: 'Operating', active: true },
  { name: 'Income tax expense', type: 'Expenses', detailType: 'Taxes Paid', group: 'Income Taxes', active: true },
  { name: 'Insurance - Disability', type: 'Expenses', detailType: 'Insurance', group: 'Operating', active: true },
  { name: 'Insurance - General', type: 'Expenses', detailType: 'Insurance', group: 'Operating', active: true },
  { name: 'Insurance - Liability', type: 'Expenses', detailType: 'Insurance', group: 'Operating', active: true },
  { name: 'Interest expense', type: 'Expenses', detailType: 'Interest Paid', group: 'Operating', active: true },
  { name: 'Legal and professional fees', type: 'Expenses', detailType: 'Legal & Professional Fees', group: 'Operating', active: true },
  { name: 'Loan impairment', type: 'Expenses', detailType: 'Bad Debts', group: 'Operating', active: true },
  { name: 'Management compensation', type: 'Expenses', detailType: 'Payroll Expenses', group: 'Operating', active: true },
  { name: 'Meals and entertainment', type: 'Expenses', detailType: 'Meals & Entertainment', group: 'Operating', active: true },
  { name: 'Office expenses', type: 'Expenses', detailType: 'Office/General Administrative Expenses', group: 'Operating', active: true },
  { name: 'Other general and administrative expenses', type: 'Expenses', detailType: 'Office/General Administrative Expenses', group: 'Operating', active: true },
  { name: 'Other selling expenses', type: 'Expenses', detailType: 'Other Business Expenses', group: 'Operating', active: true },
  { name: 'Other Types of Expenses-Advertising Expenses', type: 'Expenses', detailType: 'Advertising/Promotional', group: 'Operating', active: true },
  { name: 'Payroll Expenses', type: 'Expenses', detailType: 'Office/General Administrative Expenses', group: 'Operating', active: true },
  { name: 'Purchases', type: 'Expenses', detailType: 'Supplies & Materials', group: 'Operating', active: true },
  { name: 'Rent or lease payments', type: 'Expenses', detailType: 'Rent or Lease of Buildings', group: 'Operating', active: true },
  { name: 'Repairs and Maintenance', type: 'Expenses', detailType: 'Repair & Maintenance', group: 'Operating', active: true },
  { name: 'Shipping and delivery expense', type: 'Expenses', detailType: 'Shipping, Freight & Delivery', group: 'Operating', active: true },
  { name: 'Stationery and printing', type: 'Expenses', detailType: 'Office/General Administrative Expenses', group: 'Operating', active: true },
  { name: 'Supplies', type: 'Expenses', detailType: 'Supplies & Materials', group: 'Operating', active: true },
  { name: 'Travel expenses - general and admin expenses', type: 'Expenses', detailType: 'Travel', group: 'Operating', active: true },
  { name: 'Travel expenses - selling expenses', type: 'Expenses', detailType: 'Travel', group: 'Operating', active: true },
  { name: 'Uncategorised Expense', type: 'Expenses', detailType: 'Other Miscellaneous Service Cost', group: 'Operating', active: true },
  { name: 'Utilities', type: 'Expenses', detailType: 'Utilities', group: 'Operating', active: true },
  { name: 'Wage expenses', type: 'Expenses', detailType: 'Payroll Expenses', group: 'Operating', active: true },
  { name: 'Water', type: 'Expenses', detailType: 'Utilities', group: 'Operating', active: true },
  { name: 'Amortisation expense', type: 'Other expense', detailType: 'Amortization', group: 'Operating', active: true },
  { name: 'Depreciation', type: 'Other expense', detailType: 'Depreciation', group: 'Operating', active: true },
  { name: 'Loss on discontinued operations, net of tax', type: 'Other expense', detailType: 'Other Miscellaneous Expense', group: 'Discontinued Operations', active: true },
  { name: 'Loss on Disposal of Fixed Asset', type: 'Other expense', detailType: 'Other Miscellaneous Expense', group: 'Investing', active: true },
  { name: 'Other Expense', type: 'Other expense', detailType: 'Other Miscellaneous Expense', group: 'Operating', active: true },
]
