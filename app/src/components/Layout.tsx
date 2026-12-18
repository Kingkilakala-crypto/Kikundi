import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import {
  LayoutDashboard,
  Users,
  PieChart,
  Banknote,
  UserCog,
  Sprout,
  BookOpen,
  ChevronDown,
  ClipboardList,
  Receipt,
  NotebookPen,
  FileBarChart,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Settings2,
  Landmark,
  Truck,
  UserRound,
  FilePlus2,
  ClipboardCheck,
  HandCoins,
  Wallet,
  LogOut,
  Menu,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth, ROLE_LABELS } from '@/lib/auth'
import { useStore } from '@/lib/store'
import { isCloudOn } from '@/lib/cloud'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'

const ACCOUNTING_PATHS = ['/accounts', '/expenses', '/journal', '/suppliers', '/customers']
const REPORT_PATHS = ['/reports']
const SETTINGS_PATHS = ['/settings']
const MANAGER_PATHS = ['/manager', '/members', '/shares', '/loans']

const settingsChildren = [
  { to: '/settings/general', label: 'General Settings', icon: Settings2 },
  { to: '/settings/microfinance', label: 'Microfinance Settings', icon: Landmark },
]

const managerChildren = [
  { to: '/manager/members', label: 'Members', icon: Users },
  { to: '/manager/shares', label: 'Shares', icon: PieChart },
  { to: '/manager/applications', label: 'Loan Application', icon: FilePlus2 },
  { to: '/manager/approvals', label: 'Loan Approval', icon: ClipboardCheck },
  { to: '/manager/disbursements', label: 'Loan Disbursements', icon: Landmark },
  { to: '/manager/payments', label: 'Receive Payment', icon: HandCoins },
  { to: '/manager/balances', label: 'Member Balance', icon: Wallet, end: true },
]

const accountingChildren = [
  { to: '/accounts', label: 'Chart of Accounts', icon: ClipboardList, end: true },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/journal', label: 'Journal Entries', icon: NotebookPen },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/customers', label: 'Customers', icon: UserRound },
]

const reportChildren = [
  { to: '/reports/summary', label: 'Summary report', icon: FileBarChart },
  { to: '/reports/detail', label: 'Detail report', icon: FileBarChart },
]

const mobileNav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/manager/applications', label: 'Manager', icon: Banknote },
  { to: '/manager/balances', label: 'Balances', icon: Wallet },
  { to: '/accounts', label: 'Accounts', icon: BookOpen },
  { to: '/staff', label: 'Staff', icon: UserCog },
]

/** Every destination, grouped for the phone drawer — mirrors the desktop sidebar. */
const drawerSections = [
  { label: '', links: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  { label: 'Settings', links: settingsChildren },
  { label: 'Loan Manager', links: managerChildren },
  { label: 'Accounting', links: accountingChildren },
  { label: 'Financial Report', links: reportChildren },
  { label: '', links: [{ to: '/staff', label: 'Staff', icon: UserCog }] },
]

const COLLAPSE_KEY = 'kikundi-sidebar-collapsed'

function linkClass(isActive: boolean) {
  return cn(
    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
    'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
    isActive ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/70',
  )
}

export default function Layout() {
  const { pathname } = useLocation()
  const { role, memberName, logout } = useAuth()
  const { db } = useStore()
  const { orgName, logo } = db.settings.general
  const inAccounting = ACCOUNTING_PATHS.some((p) => pathname.startsWith(p))
  const inReports = REPORT_PATHS.some((p) => pathname.startsWith(p))
  const inSettings = SETTINGS_PATHS.some((p) => pathname.startsWith(p))
  const inManager = MANAGER_PATHS.some((p) => pathname.startsWith(p))
  const [open, setOpen] = useState(true)
  const [reportsOpen, setReportsOpen] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(true)
  const [managerOpen, setManagerOpen] = useState(true)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(COLLAPSE_KEY) === '1',
  )
  const [navOpen, setNavOpen] = useState(false)

  const toggleCollapsed = (v: boolean) => {
    setCollapsed(v)
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0')
  }

  return (
    <div className="flex min-h-dvh bg-background">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-20 flex w-60 flex-col bg-sidebar text-sidebar-foreground max-md:hidden print:hidden',
          collapsed && 'md:hidden',
        )}
      >
        <div className="flex items-center gap-2.5 px-5 py-6">
          {logo ? (
            <img src={logo} alt={orgName} className="size-9 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Sprout className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-tight tracking-tight">
              {orgName || 'Kikundi'}
            </p>
            <p className="text-xs text-sidebar-foreground/60">Microfinance System</p>
          </div>
          <button
            type="button"
            onClick={() => toggleCollapsed(true)}
            aria-label="Hide sidebar"
            title="Hide sidebar"
            className="rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <PanelLeftClose className="size-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          <NavLink to="/" end className={({ isActive }) => linkClass(isActive)}>
            <LayoutDashboard className="size-[18px]" />
            Dashboard
          </NavLink>

          {/* Settings dropdown (directly below Dashboard) */}
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            className={cn(linkClass(inSettings), 'w-full cursor-pointer justify-between')}
          >
            <span className="flex items-center gap-3">
              <Settings className="size-[18px]" />
              Settings
            </span>
            <ChevronDown
              className={cn('size-4 transition-transform duration-200', settingsOpen && 'rotate-180')}
            />
          </button>
          {settingsOpen && (
            <div className="ml-4 space-y-1 border-l border-sidebar-border pl-3">
              {settingsChildren.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) => cn(linkClass(isActive), 'py-2 text-[13px]')}
                >
                  <Icon className="size-4" />
                  {label}
                </NavLink>
              ))}
            </div>
          )}

          {/* Loan Manager dropdown */}
          <button
            type="button"
            onClick={() => setManagerOpen((v) => !v)}
            aria-expanded={managerOpen}
            className={cn(linkClass(inManager), 'w-full cursor-pointer justify-between')}
          >
            <span className="flex items-center gap-3">
              <Banknote className="size-[18px]" />
              Loan Manager
            </span>
            <ChevronDown
              className={cn('size-4 transition-transform duration-200', managerOpen && 'rotate-180')}
            />
          </button>
          {managerOpen && (
            <div className="ml-4 space-y-1 border-l border-sidebar-border pl-3">
              {managerChildren.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) => cn(linkClass(isActive), 'py-2 text-[13px]')}
                >
                  <Icon className="size-4" />
                  {label}
                </NavLink>
              ))}
            </div>
          )}

          {/* Accounting dropdown */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className={cn(linkClass(inAccounting), 'w-full cursor-pointer justify-between')}
          >
            <span className="flex items-center gap-3">
              <BookOpen className="size-[18px]" />
              Accounting
            </span>
            <ChevronDown
              className={cn('size-4 transition-transform duration-200', open && 'rotate-180')}
            />
          </button>
          {open && (
            <div className="ml-4 space-y-1 border-l border-sidebar-border pl-3">
              {accountingChildren.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) => cn(linkClass(isActive), 'py-2 text-[13px]')}
                >
                  <Icon className="size-4" />
                  {label}
                </NavLink>
              ))}
            </div>
          )}

          {/* Financial Report dropdown */}
          <button
            type="button"
            onClick={() => setReportsOpen((v) => !v)}
            aria-expanded={reportsOpen}
            className={cn(linkClass(inReports), 'w-full cursor-pointer justify-between')}
          >
            <span className="flex items-center gap-3">
              <FileBarChart className="size-[18px]" />
              Financial Report
            </span>
            <ChevronDown
              className={cn('size-4 transition-transform duration-200', reportsOpen && 'rotate-180')}
            />
          </button>
          {reportsOpen && (
            <div className="ml-4 space-y-1 border-l border-sidebar-border pl-3">
              {reportChildren.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) => cn(linkClass(isActive), 'py-2 text-[13px]')}
                >
                  <Icon className="size-4" />
                  {label}
                </NavLink>
              ))}
            </div>
          )}

          <NavLink to="/staff" className={({ isActive }) => linkClass(isActive)}>
            <UserCog className="size-[18px]" />
            Staff
          </NavLink>
        </nav>
        <div className="space-y-3 px-5 py-4">
          <div className="flex items-center gap-2.5 rounded-lg border border-sidebar-border px-3 py-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent">
              <UserRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{memberName}</p>
              <p className="text-[11px] text-sidebar-foreground/60">{ROLE_LABELS[role]}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              aria-label="Log out"
              title="Log out"
              className="rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <LogOut className="size-4" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-sidebar-foreground/50">
            {isCloudOn()
              ? 'Cloud sync is on — data is shared with all your devices.'
              : 'Data is stored on this computer (browser local storage).'}
          </p>
        </div>
      </aside>

      {/* Floating button to bring the sidebar back (desktop) */}
      {collapsed && (
        <button
          type="button"
          onClick={() => toggleCollapsed(false)}
          aria-label="Show sidebar"
          title="Show sidebar"
          className="fixed left-3 top-3 z-30 rounded-lg border bg-card p-2 shadow-sm hover:bg-secondary max-md:hidden print:hidden"
        >
          <PanelLeftOpen className="size-4" />
        </button>
      )}

      {/* Mobile top bar */}
      <div className="fixed inset-x-0 top-0 z-20 flex items-center gap-2 border-b bg-sidebar px-4 py-3 text-sidebar-foreground md:hidden print:hidden">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="Open menu"
          title="Open menu"
          className="rounded-md p-1.5 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Menu className="size-5" />
        </button>
        {logo ? (
          <img src={logo} alt={orgName} className="size-5 rounded object-cover" />
        ) : (
          <Sprout className="size-5 text-primary-foreground" />
        )}
        <span className="truncate text-sm font-bold">{orgName || 'Kikundi Microfinance'}</span>
        <span className="ml-auto truncate text-xs text-sidebar-foreground/60">
          {memberName} · {ROLE_LABELS[role]}
        </span>
        <button
          type="button"
          onClick={logout}
          aria-label="Log out"
          title="Log out"
          className="rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <LogOut className="size-4" />
        </button>
      </div>

      {/* Phone drawer — the full navigation, like the desktop sidebar */}
      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent
          side="left"
          className="w-72 gap-0 overflow-y-auto bg-sidebar p-0 text-sidebar-foreground md:hidden"
        >
          <SheetHeader className="flex-row items-center gap-2.5 border-b border-sidebar-border px-5 py-5">
            {logo ? (
              <img src={logo} alt={orgName} className="size-8 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Sprout className="size-4" />
              </span>
            )}
            <SheetTitle className="truncate text-sm font-bold text-sidebar-foreground">
              {orgName || 'Kikundi Microfinance'}
            </SheetTitle>
          </SheetHeader>
          <nav className="space-y-1 px-3 py-3" onClick={() => setNavOpen(false)}>
            {drawerSections.map((section, i) => (
              <div key={i} className={cn(i > 0 && 'mt-3')}>
                {section.label && (
                  <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                    {section.label}
                  </p>
                )}
                {section.links.map(({ to, label, icon: Icon, ...rest }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={'end' in rest && rest.end}
                    className={({ isActive }) => linkClass(isActive)}
                  >
                    <Icon className="size-[18px]" />
                    {label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col print:pl-0',
          collapsed ? 'md:pl-0' : 'md:pl-60',
        )}
      >
        <main className="flex-1 px-4 pb-24 pt-20 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card md:hidden print:hidden">
        {mobileNav.map(({ to, label, icon: Icon, ...rest }) => {
          const active =
            to === '/accounts'
              ? inAccounting
              : 'end' in rest && rest.end
                ? pathname === to
                : pathname.startsWith(to)
          return (
            <NavLink
              key={to}
              to={to}
              className={cn(
                'flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium',
                active ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              <Icon className="size-5" />
              {label}
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
