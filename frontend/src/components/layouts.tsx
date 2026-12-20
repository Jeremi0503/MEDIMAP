import {
  Connectivity,
  Install,
  ConnectionLabel,
} from '@/features/platform/connectivity'
import {
  ArrowRightLeft,
  ScanBarcode,
  Layers,
  CalendarClock,
  Truck,
  Factory,
  BellRing,
  ArrowLeft,
  ArrowUpRight,
  MapPinPlus,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Home,
  Map,
  Heart,
  Search,
  UserRound,
  LayoutDashboard,
  Store,
  History,
  Settings,
  ShieldCheck,
  ChartColumn,
  Users,
  Package,
  Building2,
  ClipboardCheck,
  ScrollText,
  BookOpen,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { AppearanceSelect } from './appearance'
import { Dialog } from './ui/foundation'
import { useDemo } from '@/features/discovery/api'

import { useCopy } from '@/features/customer/language'
import { useCustomer } from '@/features/customer/profile'
const icons: Record<string, typeof Home> = {
  Overview: LayoutDashboard,
  Inventory: Package,
  'Stock Movements': ScrollText,
  'Barcode Scanner': ScanBarcode,
  'Batch Management': Layers,
  'Expiration Monitoring': CalendarClock,
  'Purchase Orders': Truck,
  Suppliers: Factory,
  Stocktaking: ClipboardCheck,
  'Branch Transfers': ArrowRightLeft,
  Analytics: ChartColumn,
  Notifications: BellRing,
  'Staff Management': Users,
  Branches: Store,
  Staff: Users,
  Reports: ChartColumn,
  Settings,
  Users,
  'Inventory history': History,
  'Verification Center': ClipboardCheck,
  'Pharmacy Management': Building2,
  'Medicine Catalog': BookOpen,
  'Customer Reports': ShieldCheck,
  'User Management': Users,
  'Interactive Map': MapPinPlus,
  'Branch Management': Store,
  'Inventory Monitoring': Package,
  'Platform Settings': Settings,
  Announcements: BellRing,
  'System Health': ShieldCheck,
  'Audit logs': ScrollText,
}
const translated: Record<string, string> = {
  Home: 'Simula',
  Medicines: 'Mga gamot',
  Map: 'Mapa',
  Saved: 'Na-save',
  Account: 'Account',
  Search: 'Hanapin',
  About: 'Tungkol',
  Help: 'Tulong',
}
import { publicLinks, workspaceLinks, type NavItem } from './navigation'
export function Logo() {
  const demo = useDemo()
  return (
    <Link
      className="brand"
      to={demo ? '/?demo=true' : '/'}
      aria-label="MedicineMap home"
    >
      <span>
        <MapPinPlus size={26} strokeWidth={2.2} />
      </span>
      Medicine<span className="word-end">Map</span>
    </Link>
  )
}
function Links({
  items,
  onNavigate,
}: {
  items: NavItem[]
  onNavigate?: () => void
}) {
  const demo = useDemo()
  const t = useCopy()
  const { profile } = useCustomer(items.some(([path]) => path === '/saved'))
  const unread = profile?.saved.some((i) => i.restocked_at && !i.dismissed)
  return items.map(([path, label]) => {
    const Icon = icons[label]
    return (
      <NavLink
        end
        key={path}
        aria-label={label === 'Staff Management' ? 'Staff' : undefined}
        title={t(label, translated[label] ?? label)}
        to={
          demo && publicLinks.some(([url]) => url === path)
            ? path + '?demo=true'
            : path
        }
        onClick={onNavigate}
      >
        {Icon && <Icon size={18} />}
        <span>{t(label, translated[label] ?? label)}</span>
        {label === 'Saved' && unread && (
          <span className="new-alert" aria-label="New alert" />
        )}
      </NavLink>
    )
  })
}
export function MobileNavigation({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mobile-menu">
      <button
        className="icon-button"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu />
      </button>
      <Dialog open={open} title="Navigation" onClose={() => setOpen(false)}>
        <nav className="stack-links" aria-label="Mobile">
          <Links items={items} onNavigate={() => setOpen(false)} />
        </nav>
      </Dialog>
    </div>
  )
}
function BottomBar() {
  const demo = useDemo(),
    t = useCopy()
  const { profile } = useCustomer()
  const unread = profile?.saved.some((i) => i.restocked_at && !i.dismissed)
  return (
    <nav aria-label="Quick links" className="bottom-bar">
      {(
        [
          ['/', 'Home', Home],
          ['/medicines', 'Search', Search],
          ['/map', 'Map', Map],
          ['/saved', 'Saved', Heart],
          ['/account', 'Account', UserRound],
        ] as const
      ).map(([url, label, Icon]) => (
        <NavLink
          end={url === '/'}
          key={url}
          to={url + (demo ? '?demo=true' : '')}
        >
          <Icon size={21} />
          {t(label, translated[label] ?? label)}
          {label === 'Saved' && unread && (
            <span className="new-alert" aria-label="New alert" />
          )}
        </NavLink>
      ))}
    </nav>
  )
}
export function PublicNavigation() {
  return (
    <header className="topbar">
      <div className="frame bar">
        <Logo />
        <nav className="desktop-links" aria-label="Primary">
          <Links items={publicLinks} />
        </nav>
        <Link className="portal-link" to="/auth/sign-in">
          Portal sign in <ArrowUpRight size={16} />
        </Link>
        <div className="header-actions">
          <AppearanceSelect />
          <MobileNavigation
            items={[...publicLinks, ['/auth/sign-in', 'Portal sign in']]}
          />
        </div>
      </div>
    </header>
  )
}
export function PublicFooter() {
  return (
    <footer className="frame footer">
      <Logo />
      <div className="install-tools">
        <ConnectionLabel />
        <Install />
      </div>
      <nav aria-label="Footer">
        <Link to="/about">About</Link>
        <Link to="/help">Help</Link>
        <Link to="/pharmacy">Pharmacy workspace</Link>
        <Link to="/admin">Admin workspace</Link>
        <Link to="/privacy">Privacy (draft)</Link>
        <Link to="/terms">Terms (draft)</Link>
      </nav>
    </footer>
  )
}
export function RouteFrame() {
  const { pathname } = useLocation()
  const last = useRef(pathname)
  useEffect(() => {
    const heading = document.querySelector('main h1')
    document.title = (heading?.textContent ?? 'Home') + ' | MedicineMap'
    if (last.current !== pathname) {
      document.getElementById('main-content')?.focus()
      last.current = pathname
    }
  }, [pathname])
  return (
    <>
      <a className="skip" href="#main-content">
        Skip to content
      </a>
      <Connectivity>
        <Outlet />
      </Connectivity>
    </>
  )
}
export function PublicLayout() {
  return (
    <>
      <PublicNavigation />
      <BottomBar />
      <main className="frame public-main" id="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <PublicFooter />
    </>
  )
}
export function DashboardSidebar({ area }: { area: 'pharmacy' | 'admin' }) {
  return (
    <aside className="sidebar">
      <Logo />
      <nav aria-label="Workspace" className="stack-links">
        <Links items={workspaceLinks[area]} />
      </nav>
      <ConnectionLabel />
      <Link className="back-link" to="/">
        <ArrowLeft size={16} /> Public website
      </Link>
    </aside>
  )
}
export function DashboardHeader({
  area,
  collapsed,
  toggle,
}: {
  area: 'pharmacy' | 'admin'
  collapsed: boolean
  toggle: () => void
}) {
  return (
    <header className="dashboard-header">
      <button
        className="collapse-menu icon-button"
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        onClick={toggle}
      >
        {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
      </button>
      <strong>
        {area === 'admin' ? 'Administration' : 'Pharmacy workspace'}
      </strong>
      <div className="header-actions">
        <AppearanceSelect />
        <MobileNavigation
          items={[...workspaceLinks[area], ['/', 'Public website']]}
        />
      </div>
    </header>
  )
}
export function DashboardLayout({ area }: { area: 'pharmacy' | 'admin' }) {
  const [collapsed, set] = useState(false)
  return (
    <div className={collapsed ? 'workspace collapsed' : 'workspace'}>
      <DashboardSidebar area={area} />
      <div className="min-w-0">
        <DashboardHeader
          area={area}
          collapsed={collapsed}
          toggle={() => set(!collapsed)}
        />
        <main id="main-content" tabIndex={-1} className="workspace-main">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
export function AuthLayout() {
  return (
    <div className="auth-layout">
      <header className="frame bar">
        <Logo />
        <div className="header-actions">
          <AppearanceSelect />
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="auth-main">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  )
}
