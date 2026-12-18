import { NavLink } from 'react-router'
import { cn } from '@/lib/utils'

const tabs = [
  { to: '/accounts', label: 'Chart of Accounts', end: true },
  { to: '/expenses', label: 'Expenses' },
  { to: '/journal', label: 'Journal Entries' },
  { to: '/suppliers', label: 'Suppliers' },
  { to: '/customers', label: 'Customers' },
  { to: '/reports/summary', label: 'Summary reports' },
  { to: '/reports/detail', label: 'Detail reports' },
]

/** Sub-navigation between the three accounting sections (sidebar already covers desktop). */
export default function AccountingTabs() {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-secondary p-1 md:hidden">
      {tabs.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cn(
              'flex-1 whitespace-nowrap rounded-md px-3 py-2 text-center text-xs font-semibold transition-colors',
              isActive ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
            )
          }
        >
          {label}
        </NavLink>
      ))}
    </div>
  )
}
