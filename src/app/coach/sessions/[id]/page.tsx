'use client'
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useParams, useRouter } from 'next/navigation'
import { formatDate, formatTime, categoryColor } from '@/lib/utils'
import { ArrowLeft, QrCode, CheckCircle, XCircle, Clock, Users, Trash2, Link2, Copy, ChevronUp, ChevronDown, BookOpen } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'react-hot-toast'
import { usePermissionGuard } from '@/hooks/usePermissionGuard'
import { logAudit } from '@/lib/audit'

export default function SessionDetailPage() {
  const params = useParams()
  const router = useRouter()
  const supabase = createClient()
  const permitted = usePermissionGuard('sessions')
  const [session, setSession] = useState<any>(null)
  const [attendance, setAttendance] = useState<any[]>([])
  const [allPlayers, setAllPlayers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [generatingLink, setGeneratingLink] = useState(false)
  const [sessionDrills, setSessionDrills] = useState<any[]>([])
  const [availableDrills, setAvailableDrills] = useState<any[]>([])
  const [selectedDrillId, setSelectedDrillId] = useState('')

  useEffect(() => { fetchData() }, [params.id])

  async function fetchData() {
    setLoading(true)
    const { data: s } = await supabase
      .from('training_sessions')
      .select('*')
      .eq('id', params.id as string)
      .single()
    if (!s) { router.push('/coach/sessions'); return }
    setSession(s)

    const { data: att } = await supabase
      .from('attendance')
      .select('*, player:players(id, full_name, player_code, category)')
      .eq('session_id', params.id as string)
    setAttendance(att ?? [])

    const { data: players } = await supabase
      .from('players')
      .select('id, full_name, player_code, category')
      .eq('is_active', true)
      .or(s.category === 'All' ? 'category.neq.null' : `category.eq.${s.category}`)
      .order('full_name')
    setAllPlayers(players ?? [])

    const { data: sd } = await supabase
      .from('session_drills')
      .select('*, drill:drills(id, name, categories, game_format, duration_minutes)')
      .eq('session_id', params.id as string)
      .order('sort_order')
    setSessionDrills(sd ?? [])

    const { data: drillsData } = await supabase
      .from('drills')
      .select('id, name, categories, game_format, duration_minutes')
      .eq('status', 'published')
      .order('name')
    setAvailableDrills(drillsData ?? [])

    setLoading(false)
  }

  async function addDrill() {
    if (!selectedDrillId) return
    const nextOrder = sessionDrills.length
    const { error } = await supabase.from('session_drills').insert({
      session_id: params.id as string, drill_id: selectedDrillId, sort_order: nextOrder,
    })
    if (error) { toast.error('Failed to add drill'); return }
    setSelectedDrillId('')
    fetchData()
  }

  async function removeDrill(id: string) {
    const { error } = await supabase.from('session_drills').delete().eq('id', id)
    if (error) { toast.error('Failed to remove drill'); return }
    fetchData()
  }

  async function moveDrill(index: number, direction: -1 | 1) {
    const swapIndex = index + direction
    if (swapIndex < 0 || swapIndex >= sessionDrills.length) return
    const a = sessionDrills[index]
    const b = sessionDrills[swapIndex]
    await Promise.all([
      supabase.from('session_drills').update({ sort_order: b.sort_order }).eq('id', a.id),
      supabase.from('session_drills').update({ sort_order: a.sort_order }).eq('id', b.id),
    ])
    fetchData()
  }

  async function markAttendance(playerId: string, status: 'present' | 'absent') {
    const { data: { user } } = await supabase.auth.getUser()
    const existing = attendance.find(a => a.player_id === playerId)
    if (existing) {
      await supabase.from('attendance').update({ status }).eq('id', existing.id)
    } else {
      await supabase.from('attendance').insert({
        session_id: params.id, player_id: playerId, status,
        scanned_at: new Date().toISOString(), scanned_by: user?.id,
      })
    }
    fetchData()
  }

  async function generateScannerLink() {
    setGeneratingLink(true)
    const token = session.scan_token ?? crypto.randomUUID()
    if (!session.scan_token) {
      const { error } = await supabase.from('training_sessions').update({ scan_token: token }).eq('id', params.id as string)
      if (error) { toast.error('Failed to generate link'); setGeneratingLink(false); return }
      setSession((s: any) => ({ ...s, scan_token: token }))
    }
    const url = `${window.location.origin}/scan/live?session=${params.id}&token=${token}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Scanner link copied to clipboard!')
    } catch {
      toast.success('Scanner link generated')
    }
    setGeneratingLink(false)
  }

  async function deleteSession() {
    if (!confirm('Delete this session and all its attendance records?')) return
    await supabase.from('training_sessions').delete().eq('id', params.id as string)
    logAudit(supabase, { action: 'delete', entity: 'session', entity_id: params.id as string, summary: `Deleted session "${session.title}"` })
    toast.success('Session deleted')
    router.push('/coach/sessions')
  }

  if (!permitted || loading || !session) return (
    <div className="flex items-center justify-center min-h-screen text-white/30">
      <div className="animate-spin w-8 h-8 border-2 border-teal-400/30 border-t-teal-400 rounded-full"/>
    </div>
  )

  const presentIds = new Set(attendance.filter(a => a.status === 'present').map(a => a.player_id))
  const presentCount = allPlayers.filter(p => presentIds.has(p.id)).length
  const sessionPast = new Date(session.date) < new Date()

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto">
      <Link href="/coach/sessions"
        className="inline-flex items-center gap-2 text-white/40 hover:text-white text-sm mb-6 transition-colors">
        <ArrowLeft size={16}/> Sessions
      </Link>

      {/* Session header */}
      <div className="card-glass p-6 mb-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xl">{session.session_type === 'match' ? '⚽' : session.session_type === 'tournament' ? '🏆' : '🏃'}</span>
              <h1 className="text-2xl font-black font-condensed text-white">{session.title}</h1>
              <span className={`badge ${categoryColor(session.category)}`}>{session.category}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-4">
              {[
                ['Date', formatDate(session.date)],
                ['Time', `${formatTime(session.time_start)} · ${session.duration_minutes}min`],
                ['Venue', session.venue],
                ['Type', session.session_type],
                ['Attendance', `${presentCount}/${allPlayers.length}`],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="label">{label}</p>
                  <p className="text-white text-sm font-medium mt-0.5">{value}</p>
                </div>
              ))}
            </div>
            {session.notes && <p className="text-white/40 text-sm mt-3 italic">{session.notes}</p>}
          </div>
          <div className="flex flex-col gap-2">
            {!sessionPast && (
              <Link href={`/scan?session=${session.id}`} className="btn-primary flex items-center gap-2 text-sm">
                <QrCode size={14}/> Scan QR
              </Link>
            )}
            <button onClick={generateScannerLink} disabled={generatingLink} className="btn-secondary flex items-center gap-2 text-sm">
              <Link2 size={14}/> {generatingLink ? 'Generating…' : session.scan_token ? 'Copy Scanner Link' : 'Generate Scanner Link'}
            </button>
            <button onClick={deleteSession} className="btn-danger flex items-center gap-2 text-sm">
              <Trash2 size={14}/> Delete
            </button>
          </div>
        </div>
        {session.scan_token && (
          <div className="mt-4 pt-4 border-t border-white/5 flex items-center gap-3">
            <Link2 size={14} className="text-teal-400 flex-shrink-0"/>
            <code className="text-white/50 text-xs flex-1 truncate">
              {typeof window !== 'undefined' ? `${window.location.origin}/scan/live?session=${session.id}&token=${session.scan_token}` : ''}
            </code>
            <button onClick={generateScannerLink} className="text-teal-400 hover:text-teal-300 flex-shrink-0" title="Copy link">
              <Copy size={14}/>
            </button>
          </div>
        )}
      </div>

      {/* Session plan — drills assigned from the Drill Library */}
      <div className="card overflow-hidden mb-6">
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="text-white font-bold flex items-center gap-2"><BookOpen size={16} className="text-teal-400"/> Session Plan</h2>
          <span className="text-white/30 text-xs">{sessionDrills.length} drill{sessionDrills.length === 1 ? '' : 's'}</span>
        </div>
        <div className="p-4 space-y-2">
          {sessionDrills.length === 0 && (
            <p className="text-white/30 text-sm py-2">No drills added yet — build this session's plan from the library below.</p>
          )}
          {sessionDrills.map((sd, i) => (
            <div key={sd.id} className="flex items-center gap-3 p-3 rounded-lg bg-white/5">
              <div className="flex flex-col flex-shrink-0">
                <button onClick={() => moveDrill(i, -1)} disabled={i === 0}
                  className="text-white/30 hover:text-white disabled:opacity-20 disabled:hover:text-white/30 transition-colors">
                  <ChevronUp size={14}/>
                </button>
                <button onClick={() => moveDrill(i, 1)} disabled={i === sessionDrills.length - 1}
                  className="text-white/30 hover:text-white disabled:opacity-20 disabled:hover:text-white/30 transition-colors">
                  <ChevronDown size={14}/>
                </button>
              </div>
              <Link href={`/coach/drill-library/${sd.drill_id}`} className="flex-1 min-w-0">
                <p className="text-white text-sm font-medium truncate">{sd.drill?.name ?? 'Drill removed from library'}</p>
                <div className="flex items-center gap-2 text-white/30 text-xs mt-0.5">
                  {sd.drill?.game_format && <span>{sd.drill.game_format}</span>}
                  {sd.drill?.duration_minutes && <span>· {sd.drill.duration_minutes} min</span>}
                </div>
              </Link>
              <button onClick={() => removeDrill(sd.id)} className="text-white/20 hover:text-red-400 transition-colors p-1 flex-shrink-0" title="Remove from plan">
                <Trash2 size={14}/>
              </button>
            </div>
          ))}
          <div className="flex gap-2 pt-2">
            <select className="input flex-1" value={selectedDrillId} onChange={e => setSelectedDrillId(e.target.value)}>
              <option value="">Add a drill from the library…</option>
              {availableDrills.filter(d => !sessionDrills.some(sd => sd.drill_id === d.id)).map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <button onClick={addDrill} disabled={!selectedDrillId} className="btn-secondary text-sm flex-shrink-0">Add</button>
          </div>
        </div>
      </div>

      {/* Attendance list */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="text-white font-bold">Attendance Register</h2>
          <div className="flex gap-3 text-sm">
            <span className="text-green-400">{presentCount} present</span>
            <span className="text-white/30">·</span>
            <span className="text-red-400/70">{allPlayers.length - presentCount} absent</span>
          </div>
        </div>
        {allPlayers.length === 0 ? (
          <div className="p-8 text-center text-white/30">
            <Users size={36} className="mx-auto mb-3 opacity-30"/>
            <p>No players in this category</p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {allPlayers.map(p => {
              const record = attendance.find(a => a.player_id === p.id)
              const isPresent = record?.status === 'present'
              const isAbsent = record?.status === 'absent'
              return (
                <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="w-8 h-8 rounded-full bg-teal-400/10 flex items-center justify-center flex-shrink-0">
                    <span className="text-teal-400 font-bold text-xs">{p.full_name[0]}</span>
                  </div>
                  <div className="flex-1">
                    <p className="text-white text-sm font-medium">{p.full_name}</p>
                    <p className="text-white/30 text-xs font-mono">{p.player_code}</p>
                  </div>
                  {record?.scanned_at && (
                    <span className="text-white/20 text-xs hidden sm:block">
                      {new Date(record.scanned_at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {/* Manual toggle buttons */}
                  <div className="flex gap-1.5">
                    <button onClick={() => markAttendance(p.id, 'present')}
                      className={`p-1.5 rounded-lg transition-smooth ${isPresent ? 'bg-green-500/20 text-green-400' : 'text-white/20 hover:text-green-400 hover:bg-green-500/10'}`}>
                      <CheckCircle size={16}/>
                    </button>
                    <button onClick={() => markAttendance(p.id, 'absent')}
                      className={`p-1.5 rounded-lg transition-smooth ${isAbsent ? 'bg-red-500/20 text-red-400' : 'text-white/20 hover:text-red-400 hover:bg-red-500/10'}`}>
                      <XCircle size={16}/>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
