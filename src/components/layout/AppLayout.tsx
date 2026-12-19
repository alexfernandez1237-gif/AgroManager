import { Outlet, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { MobileMenu } from './MobileMenu'
import { ErrorBoundary } from '../ErrorBoundary'
import { Topbar } from './Topbar'
import { GlobalSearch } from './GlobalSearch'
import { OverlayHost } from './OverlayHost'
import { BottomNav } from './BottomNav'
import { SimpleShell } from './SimpleShell'
import { useUI } from './ui-state'
import { useScrollHints } from './useScrollHints'
import { NotifyProvider } from '../notifications/NotifyProvider'

export function AppLayout() {
  const { pathname } = useLocation()
  const { simple } = useUI()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  useScrollHints()
  return <NotifyProvider>{simple ? <SimpleShell /> : <FullShell pathname={pathname} />}</NotifyProvider>
}

function FullShell({ pathname }: { pathname: string }) {
  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      <Topbar />
      <main key={pathname} className="flex-1 px-4 sm:px-6 lg:px-10 pt-6 pb-28 lg:pt-9 lg:pb-14 w-full max-w-[1360px] mx-auto animate-fade-in">
        <ErrorBoundary><Outlet /></ErrorBoundary>
      </main>
      <MobileMenu />
      <BottomNav />
      <GlobalSearch />
      <OverlayHost />
    </div>
  )
}
