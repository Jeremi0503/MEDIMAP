import { lazy, Suspense } from 'react'
import { workspaceLinks } from '@/components/navigation'
import { ArrowRight } from 'lucide-react'
import { Link, Route, Routes } from 'react-router'
import {
  AuthLayout,
  DashboardLayout,
  PublicLayout,
  RouteFrame,
} from '@/components/layouts'
import { Home, Directory, Results, Detail, Info } from '@/pages/customer'
import { PilotNotice } from '@/pages/pilot-notices'
import { demoSupported } from '@/features/discovery/api'
import { LocationSession } from '@/features/discovery/location-session'
import { Account, Saved } from '@/features/customer/account'
import { Finder, Nearby } from '@/pages/finder'
const Workspace = lazy(() =>
  import('@/pages/workspace').then((m) => ({ default: m.Workspace })),
)
const SignIn = lazy(() =>
  import('@/pages/workspace').then((m) => ({ default: m.SignIn })),
)
const AdminDashboard = lazy(() =>
  import('@/pages/admin').then((m) => ({ default: m.AdminDashboard })),
)
const DesignSystem = lazy(() =>
  import('@/pages/design-system').then((m) => ({ default: m.DesignSystem })),
)
const loading = <p role="status">Loading page…</p>

export function App() {
  return (
    <Routes>
      <Route element={<RouteFrame />}>
        <Route element={<PublicLayout />}>
          <Route element={<LocationSession />}>
            <Route index element={<Home />} />
            <Route path="medicines" element={<Directory />} />
            <Route path="pharmacies" element={<Nearby />} />
            <Route path="map" element={<Nearby />} />
            <Route path="finder" element={<Finder />} />
            <Route path="medicines/:id" element={<Results />} />
            <Route path="pharmacies/:branchId" element={<Detail />} />
          </Route>
          {demoSupported && (
            <Route
              path="design-system"
              element={
                <Suspense fallback={loading}>
                  <DesignSystem />
                </Suspense>
              }
            />
          )}
          <Route path="about" element={<Info />} />
          <Route path="help" element={<Info help />} />
          <Route path="saved" element={<Saved />} />
          <Route path="account" element={<Account />} />
          <Route path="privacy" element={<PilotNotice privacy />} />
          <Route path="terms" element={<PilotNotice />} />
          <Route
            path="*"
            element={
              <>
                <h1 className="page-title">Page not found</h1>
                <Link className="primary-link" to="/">
                  Return home <ArrowRight size={16} />
                </Link>
              </>
            }
          />
        </Route>
        {(['pharmacy', 'admin'] as const).map((area) => (
          <Route key={area} element={<DashboardLayout area={area} />}>
            {workspaceLinks[area].map(([path, label]) => (
              <Route
                key={path}
                path={path}
                element={
                  <Suspense fallback={loading}>
                    {area === 'pharmacy' ? (
                      <Workspace title={label} />
                    ) : (
                      <AdminDashboard key={path} title={label} />
                    )}
                  </Suspense>
                }
              />
            ))}
          </Route>
        ))}
        <Route element={<AuthLayout />}>
          <Route
            path="/auth/sign-in"
            element={
              <Suspense fallback={loading}>
                <SignIn />
              </Suspense>
            }
          />
        </Route>
      </Route>
    </Routes>
  )
}
