import { Outlet, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { GlobalSearch } from './GlobalSearch'
import { OverlayHost } from './OverlayHost'
import { Shortcuts } from './Shortcuts'
import { Tour } from './Tour'
import { BottomNav } from './BottomNav'

export function AppLayout() {
  const { pathname } = useLocation()
  // Al cambiar el tema se redibuja la pantalla para que los gráficos tomen la paleta nueva.
  const [themeKey, setThemeKey] = useState(0)
  useEffect(() => {
    const on = () => setThemeKey((k) => k + 1)
    window.addEventListener('agm:theme', on)
    return () => window.removeEventListener('agm:theme', on)
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div key={themeKey} className="flex min-h-dvh">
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
      <Shortcuts />
      <Tour />
    </div>
  )
}
