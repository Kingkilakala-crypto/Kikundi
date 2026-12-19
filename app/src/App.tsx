import { Routes, Route, Navigate } from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import Layout from '@/components/Layout'
import { RequireFull } from '@/components/common'
import Dashboard from '@/pages/Dashboard'
import Members from '@/pages/Members'
import Shares from '@/pages/Shares'
import LoanApplications from '@/pages/LoanApplications'
import LoanView from '@/pages/LoanView'
import LoanApprovals from '@/pages/LoanApprovals'
import LoanDisbursements from '@/pages/LoanDisbursements'
import ReceivePayments from '@/pages/ReceivePayments'
import MemberBalances from '@/pages/MemberBalances'
import MemberStatement from '@/pages/MemberStatement'
import Staff from '@/pages/Staff'
import ChartOfAccounts from '@/pages/ChartOfAccounts'
import AccountForm from '@/pages/AccountForm'
import AccountView from '@/pages/AccountView'
import Expenses from '@/pages/Expenses'
import Contacts from '@/pages/Contacts'
import Journal from '@/pages/Journal'
import JournalNew from '@/pages/JournalNew'
import Reports from '@/pages/Reports'
import TrialBalance from '@/pages/TrialBalance'
import BalanceSheet from '@/pages/BalanceSheet'
import IncomeStatement from '@/pages/IncomeStatement'
import GeneralLedger from '@/pages/GeneralLedger'
import CashFlow from '@/pages/CashFlow'
import BadDebts from '@/pages/BadDebts'
import AuditReport from '@/pages/AuditReport'
import GeneralSettings from '@/pages/GeneralSettings'
import MicrofinanceSettings from '@/pages/MicrofinanceSettings'

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/settings" element={<RequireFull><GeneralSettings /></RequireFull>} />
          <Route path="/settings/general" element={<RequireFull><GeneralSettings /></RequireFull>} />
          <Route path="/settings/microfinance" element={<RequireFull><MicrofinanceSettings /></RequireFull>} />
          <Route path="/manager" element={<Navigate to="/manager/applications" replace />} />
          <Route path="/manager/members" element={<Members />} />
          <Route path="/manager/shares" element={<Shares />} />
          <Route path="/manager/applications" element={<LoanApplications />} />
          <Route path="/manager/applications/:id" element={<LoanView />} />
          <Route path="/manager/approvals" element={<LoanApprovals />} />
          <Route path="/manager/disbursements" element={<LoanDisbursements />} />
          <Route path="/manager/payments" element={<ReceivePayments />} />
          <Route path="/manager/balances" element={<MemberBalances />} />
          <Route path="/manager/balances/:id" element={<MemberStatement />} />
          {/* old paths keep working */}
          <Route path="/members" element={<Navigate to="/manager/members" replace />} />
          <Route path="/shares" element={<Navigate to="/manager/shares" replace />} />
          <Route path="/loans" element={<Navigate to="/manager/applications" replace />} />
          <Route path="/staff" element={<Staff />} />
          <Route path="/accounts" element={<ChartOfAccounts />} />
          <Route path="/accounts/new" element={<RequireFull><AccountForm /></RequireFull>} />
          <Route path="/accounts/:id" element={<AccountView />} />
          <Route path="/accounts/:id/edit" element={<RequireFull><AccountForm /></RequireFull>} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/suppliers" element={<Contacts kind="supplier" />} />
          <Route path="/customers" element={<Contacts kind="customer" />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/journal/new" element={<RequireFull><JournalNew /></RequireFull>} />
          <Route path="/journal/:id/edit" element={<RequireFull><JournalNew /></RequireFull>} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/summary" element={<Reports variant="summary" />} />
          <Route path="/reports/detail" element={<Reports variant="detail" />} />
          <Route path="/reports/detail/trial-balance" element={<TrialBalance />} />
          <Route path="/reports/detail/balance-sheet" element={<BalanceSheet />} />
          <Route path="/reports/detail/income-statement" element={<IncomeStatement />} />
          <Route path="/reports/detail/general-ledger" element={<GeneralLedger />} />
          <Route path="/reports/detail/cash-flow" element={<CashFlow />} />
          <Route path="/reports/detail/bad-debts" element={<BadDebts />} />
          <Route path="/reports/detail/audit" element={<RequireFull><AuditReport /></RequireFull>} />
          <Route path="/reports/detail/removed-liabilities" element={<Navigate to="/reports/detail/audit" replace />} />
          <Route path="/reports/summary/balance-sheet" element={<BalanceSheet variant="summary" />} />
          <Route path="/reports/summary/income-statement" element={<IncomeStatement variant="summary" />} />
          <Route path="/reports/summary/cash-flow" element={<CashFlow variant="summary" />} />
          <Route path="*" element={<Dashboard />} />
        </Route>
      </Routes>
      <Toaster position="top-center" richColors />
    </>
  )
}
