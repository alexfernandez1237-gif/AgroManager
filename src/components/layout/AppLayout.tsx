import { Outlet, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { GlobalSearch } from './GlobalSearch'
import { OverlayHost } from './OverlayHost'
import { BottomNav } from './BottomNav'
import { SimpleShell } from './SimpleShell'
import { useUI } from './ui-state'

export function AppLayout() {
  const { pathname } = useLocation()
  const { simple } = useUI()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  if (simple) return <SimpleShell />
  return (
    <div className="flex min-h-dvh">
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        <Topbar />
        <main key={pathname} className="flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:py-7 w-full max-w-[1440px] mx-auto animate-fade-in">
          <Outlet />
        </main>
      </div>
      <BottomNav />
      <GlobalSearch />
      <OverlayHost />
    </div>
  )
}
