'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { hasPermission } from '@/lib/permissions'
import { LogOut, ChevronRight } from 'lucide-react'
import { coachNav, adminOnlyNav, parentNav, playerNav } from '@/lib/navItems'
import Logo from '@/components/Logo'

export default function Sidebar({ role, userName, permissions }: { role: string; userName: string; permissions?: string[] | null }) {
  const pathname = usePathname()
  const supabase = createClient()
  const profile = { role, permissions }
  const nav = (role === 'coach' || role === 'admin'
    ? [...coachNav, ...(role === 'admin' ? adminOnlyNav : [])]
    : role === 'parent' ? parentNav : playerNav
  ).filter(item => !item.area || hasPermission(profile, item.area))

  async function handleLogout() {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  return (
    // Glass panel floating over the page instead of an opaque rail — uses
    // the shared `.glass-strong` token (translucent navy + blur) so this
    // still reads as the same navy/teal brand, just as a layered surface
    // rather than a flat fill. `.transition-smooth` keeps motion consistent
    // with the rest of the glassmorphism pass.
    <aside className="hidden md:flex flex-col w-64 h-screen glass-strong fixed left-0 top-0 z-40 overflow-hidden">
      <div className="p-5 border-b border-white/10 flex-shrink-0">
        <div className="flex items-center gap-3">
          <Logo size={40} />
          <div>
            <div className="font-bold text-white text-sm">OPFC Connect</div>
            <div className="text-white/30 text-xs capitalize">{role} Portal</div>
          </div>
        </div>
      </div>
      <nav className="flex-1 p-4 space-y-0.5 overflow-y-auto">
        {nav.map(item => {
          const isActive = pathname === item.href ||
            (item.href !== '/coach' && item.href !== '/parent' && item.href !== '/player' &&
             pathname.startsWith(item.href))
          return (
            <Link key={item.href} href={item.href}
              className={cn(isActive ? 'nav-item-active' : 'nav-item', 'text-sm transition-smooth')}>
              <item.icon size={18}/>
              <span>{item.label}</span>
              {isActive && <ChevronRight size={14} className="ml-auto opacity-50"/>}
            </Link>
          )
        })}
      </nav>
      <div className="p-4 border-t border-white/10 flex-shrink-0">
        <div className="flex items-center gap-3 px-3 py-2 mb-2">
          <div className="w-8 h-8 rounded-full bg-teal-400/20 border border-teal-400/30 flex items-center justify-center flex-shrink-0">
            <span className="text-teal-400 font-bold text-xs">{userName[0]?.toUpperCase()}</span>
          </div>
          <div className="min-w-0">
            <div className="text-white text-sm font-medium truncate">{userName}</div>
            <div className="text-white/30 text-xs capitalize">{role}</div>
          </div>
        </div>
        <button onClick={handleLogout}
          className="flex items-center gap-2 px-4 py-2.5 w-full rounded-xl text-white/50 hover:text-red-400 hover:bg-red-400/10 transition-smooth text-sm">
          <LogOut size={16}/> Sign Out
        </button>
      </div>
    </aside>
  )
}
