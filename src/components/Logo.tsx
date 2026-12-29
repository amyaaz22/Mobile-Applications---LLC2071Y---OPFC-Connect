'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

const supabase = createClient()

// Single source of truth for the club mark: the real uploaded logo
// (club_settings.club_info.logo_url, set from Club Settings) when present,
// falling back to the teal "OPFC" glyph everywhere this used to be
// hand-duplicated (Sidebar, the live scanner, …) so a logo upload actually
// shows up app-wide instead of only on the one screen that happened to
// check for it.
interface LogoProps {
  size?: number
  className?: string
}

export default function Logo({ size = 40, className = '' }: LogoProps) {
  const [logoUrl, setLogoUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('club_settings')
      .select('value')
      .eq('key', 'club_info')
      .single()
      .then(({ data }) => {
        if (!cancelled) setLogoUrl((data?.value as any)?.logo_url ?? null)
      })
    return () => { cancelled = true }
  }, [])

  return (
    <div
      className={`rounded-full bg-teal-400 flex items-center justify-center flex-shrink-0 overflow-hidden ${className}`}
      style={{ width: size, height: size }}
    >
      {logoUrl ? (
        <img src={logoUrl} alt="Club logo" className="w-full h-full object-contain p-1" />
      ) : (
        <span
          className="text-navy-900 font-black font-condensed"
          style={{ fontSize: Math.max(8, size * 0.28) }}
        >
          OPFC
        </span>
      )}
    </div>
  )
}
