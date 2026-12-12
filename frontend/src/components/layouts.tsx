import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  MapPinPlus,
  Menu,
  PanelsTopLeft,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { AppearanceSelect } from './appearance'
import { Dialog } from './ui/foundation'
import { useDemo } from '@/features/discovery/api'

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
  return items.map(([path, label]) => (
    <NavLink
      end
      key={path}
      to={
        demo && publicLinks.some(([url]) => url === path)
          ? path + '?demo=true'
          : path
      }
      onClick={onNavigate}
    >
      {label}
    </NavLink>
  ))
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
      <nav aria-label="Footer">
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
      <Outlet />
    </>
  )
}
export function PublicLayout() {
  return (
    <>
      <PublicNavigation />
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
      <Link className="back-link" to="/">
        <ArrowLeft size={16} /> Public website
      </Link>
    </aside>
  )
}
export function DashboardHeader({ area }: { area: 'pharmacy' | 'admin' }) {
  return (
    <header className="dashboard-header">
      <PanelsTopLeft aria-hidden="true" size={20} />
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
  return (
    <div className="workspace">
      <DashboardSidebar area={area} />
      <div className="min-w-0">
        <DashboardHeader area={area} />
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
